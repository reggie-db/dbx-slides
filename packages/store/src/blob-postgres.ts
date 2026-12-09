// A PostgreSQL BlobClient for Bun. The BlobStore owns deck synchronization and revision
// semantics; this adapter supplies its byte storage contract with atomic conditional writes.
import { createHash } from 'node:crypto';

import type * as BunRuntime from 'bun';
import { z } from 'zod';

import type { BlobCallOptions, BlobClient, BlobEntry, BlobPutOptions } from './blob-store.ts';
import { BlobExistsError, BlobPreconditionError, BlobStaleReadError } from './blob-store.ts';
import type { PostgresConnectionEndpoint } from './postgres-connection.ts';
import { postgresConnectionOptions } from './postgres-connection.ts';
import { isSafeKey } from './seed.ts';

const TABLE = 'turboslide_blobs';
const MIGRATIONS_TABLE = 'turboslide_blob_migrations';
const BUN_SQL_MODULE = 'bun';

/** Dedicated application schema, independent of the connecting database identity. */
export const DEFAULT_POSTGRES_BLOB_SCHEMA = 'dbx_slides';

/** PostgreSQL schema selected by the host application, never a user namespace. */
export const PostgresBlobSchemaName = z
  .string()
  .trim()
  .regex(/^[A-Za-z_][A-Za-z0-9_$]{0,62}$/)
  .describe('Dedicated PostgreSQL schema shared across application storage identities');

type EntryRow = {
  pathname: string;
  size: number;
  version: string;
  uploaded_at: Date | string;
};

type BodyRow = EntryRow & {
  body: Uint8Array;
};

export type PostgresBlobClient = BlobClient & {
  close: () => Promise<void>;
  location: string;
};

function versionOf(bytes: Uint8Array): string {
  return `"${createHash('md5').update(bytes).digest('hex')}"`;
}

function validatePostgresUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new TypeError('PostgreSQL storage needs a valid postgres:// or postgresql:// URL');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new TypeError('PostgreSQL storage needs a postgres:// or postgresql:// URL');
  }
  if (url.hostname === '' || url.pathname === '' || url.pathname === '/') {
    throw new TypeError('The PostgreSQL URL must name a host and database');
  }
  return url;
}

function connectionLocation(url: URL): string {
  return `${url.protocol}//${url.host}${url.pathname}`;
}

function pathnameOf(pathname: string): string {
  if (!isSafeKey(pathname)) throw new TypeError(`${pathname} is not a safe blob pathname`);
  return pathname;
}

function uploadedAt(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function entryOf(row: EntryRow): BlobEntry {
  return {
    pathname: row.pathname,
    url: `urn:turboslide:postgres:${encodeURIComponent(row.pathname)}`,
    size: Number(row.size),
    version: row.version,
    uploadedAt: uploadedAt(row.uploaded_at),
  };
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted', 'AbortError');
}

async function query<T>(
  pending: BunRuntime.SQL.Query<T>,
  options: BlobCallOptions | undefined,
): Promise<T> {
  const signal = options?.signal;
  if (signal?.aborted) {
    pending.cancel();
    throw abortReason(signal);
  }
  const cancel = () => pending.cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    return await pending;
  } catch (error) {
    if (signal?.aborted) throw abortReason(signal);
    throw error;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

/**
 * Opens the PostgreSQL byte store in the application's dedicated shared schema.
 * The URL is validated before Bun opens a connection so usage errors never echo credentials.
 */
export async function postgresBlobClient(
  source: string | PostgresConnectionEndpoint,
  storageOptions: { schema?: string } = {},
): Promise<PostgresBlobClient> {
  const schema = PostgresBlobSchemaName.parse(
    storageOptions.schema ?? DEFAULT_POSTGRES_BLOB_SCHEMA,
  );
  const table = `${schema}.${TABLE}`;
  const connection =
    typeof source === 'string'
      ? { url: validatePostgresUrl(source) }
      : await postgresConnectionOptions(source);
  const { SQL } = (await import(BUN_SQL_MODULE)) as typeof BunRuntime;
  const sql = new SQL(connection.url, {
    max: 10,
    idleTimeout: 30_000,
    connectionTimeout: 10_000,
    ...('password' in connection
      ? { password: connection.password, database: connection.database }
      : {}),
  });
  try {
    await sql.connect();
    await sql.begin(async (transaction) => {
      await transaction`SELECT pg_advisory_xact_lock(hashtextextended(${table}, 0))`;
      const [existing] = await transaction<{ present: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = ${schema}) AS present
      `;
      if (!existing?.present) await transaction`CREATE SCHEMA ${transaction(schema)}`;
      // One-time import only when this identity owns the old table.
      // Creating the destination here preserves the
      // host's default grants; ALTER TABLE SET SCHEMA would retain stale ACLs.
      const [legacy] = await transaction<{ owned: boolean }[]>`
        SELECT relowner = (SELECT oid FROM pg_roles WHERE rolname = CURRENT_USER) AS owned
        FROM pg_class WHERE oid = to_regclass(${'public.' + TABLE})
      `;
      await transaction`
        CREATE TABLE IF NOT EXISTS ${transaction(table)} (
          pathname TEXT PRIMARY KEY,
          body BYTEA NOT NULL,
          version TEXT NOT NULL,
          content_type TEXT,
          uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      if (legacy?.owned) {
        const migrations = `${schema}.${MIGRATIONS_TABLE}`;
        const legacySource = `public.${TABLE}`;
        await transaction`CREATE TABLE IF NOT EXISTS ${transaction(migrations)} (source TEXT PRIMARY KEY)`;
        const imported = await transaction<{ source: string }[]>`
          INSERT INTO ${transaction(migrations)} (source) VALUES (${legacySource})
          ON CONFLICT DO NOTHING RETURNING source
        `;
        if (imported.length) {
          await transaction`
            INSERT INTO ${transaction(table)} (pathname, body, version, content_type, uploaded_at)
            SELECT pathname, body, version, content_type, uploaded_at
            FROM ${transaction(legacySource)}
            ON CONFLICT (pathname) DO NOTHING
          `;
        }
      }
    });
  } catch (error) {
    await sql.close({ timeout: 0 });
    throw error;
  }

  const entries = async (prefix: string, options?: BlobCallOptions): Promise<BlobEntry[]> => {
    const rows = await query<EntryRow[]>(
      sql<EntryRow[]>`
        SELECT
          pathname,
          OCTET_LENGTH(body)::INTEGER AS size,
          version,
          uploaded_at
        FROM ${sql(table)}
        WHERE LEFT(pathname, LENGTH(${prefix})) = ${prefix}
        ORDER BY pathname
      `,
      options,
    );
    return rows.map(entryOf);
  };

  return {
    location: `${connectionLocation(connection.url)}#${table}`,
    async head(pathname, options) {
      const safe = pathnameOf(pathname);
      const rows = await query<EntryRow[]>(
        sql<EntryRow[]>`
          SELECT
            pathname,
            OCTET_LENGTH(body)::INTEGER AS size,
            version,
            uploaded_at
          FROM ${sql(table)}
          WHERE pathname = ${safe}
        `,
        options,
      );
      const row = rows[0];
      return row === undefined ? null : entryOf(row);
    },
    async get(pathname, options) {
      const safe = pathnameOf(pathname);
      const rows = await query<BodyRow[]>(
        sql<BodyRow[]>`
          SELECT
            pathname,
            body,
            OCTET_LENGTH(body)::INTEGER AS size,
            version,
            uploaded_at
          FROM ${sql(table)}
          WHERE pathname = ${safe}
        `,
        options,
      );
      const row = rows[0];
      if (row === undefined) return null;
      if (options?.version !== undefined && row.version !== options.version) {
        throw new BlobStaleReadError(safe, options.version);
      }
      return { entry: entryOf(row), bytes: new Uint8Array(row.body) };
    },
    async list(prefix, options) {
      return entries(prefix, options);
    },
    async folders(prefix, options) {
      const out = new Set<string>();
      for (const entry of await entries(prefix, options)) {
        const rest = entry.pathname.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash > 0) out.add(`${prefix}${rest.slice(0, slash)}/`);
      }
      return [...out].sort();
    },
    async files(prefix, options) {
      return (await entries(prefix, options)).filter(
        (entry) => !entry.pathname.slice(prefix.length).includes('/'),
      );
    },
    async put(pathname, bytes, options: BlobPutOptions) {
      const safe = pathnameOf(pathname);
      const version = versionOf(bytes);
      const contentType = options.contentType ?? null;
      let rows: EntryRow[];
      if (!options.overwrite) {
        rows = await query<EntryRow[]>(
          sql<EntryRow[]>`
            INSERT INTO ${sql(table)} (
              pathname,
              body,
              version,
              content_type,
              uploaded_at
            )
            VALUES (${safe}, ${bytes}, ${version}, ${contentType}, NOW())
            ON CONFLICT (pathname) DO NOTHING
            RETURNING
              pathname,
              OCTET_LENGTH(body)::INTEGER AS size,
              version,
              uploaded_at
          `,
          options,
        );
        if (rows.length === 0) throw new BlobExistsError(safe);
      } else if (options.ifMatch !== undefined) {
        rows = await query<EntryRow[]>(
          sql<EntryRow[]>`
            UPDATE ${sql(table)}
            SET
              body = ${bytes},
              version = ${version},
              content_type = ${contentType},
              uploaded_at = NOW()
            WHERE pathname = ${safe} AND version = ${options.ifMatch}
            RETURNING
              pathname,
              OCTET_LENGTH(body)::INTEGER AS size,
              version,
              uploaded_at
          `,
          options,
        );
        if (rows.length === 0) throw new BlobPreconditionError(safe);
      } else {
        rows = await query<EntryRow[]>(
          sql<EntryRow[]>`
            INSERT INTO ${sql(table)} (
              pathname,
              body,
              version,
              content_type,
              uploaded_at
            )
            VALUES (${safe}, ${bytes}, ${version}, ${contentType}, NOW())
            ON CONFLICT (pathname) DO UPDATE
            SET
              body = EXCLUDED.body,
              version = EXCLUDED.version,
              content_type = EXCLUDED.content_type,
              uploaded_at = EXCLUDED.uploaded_at
            RETURNING
              pathname,
              OCTET_LENGTH(body)::INTEGER AS size,
              version,
              uploaded_at
          `,
          options,
        );
      }
      const row = rows[0];
      if (row === undefined) throw new Error(`PostgreSQL did not return the stored ${TABLE} row`);
      return entryOf(row);
    },
    async del(pathnames, options) {
      const safe = pathnames.map(pathnameOf);
      if (safe.length === 0) return;
      await query(
        sql`DELETE FROM ${sql(table)} WHERE pathname = ANY(${sql.array(safe, 'TEXT')})`,
        options,
      );
    },
    async close() {
      await sql.close({ timeout: 5 });
    },
  };
}
