// A PostgreSQL BlobClient for Bun. The BlobStore owns deck synchronization and revision
// semantics; this adapter supplies its byte storage contract with atomic conditional writes.
import { createHash } from 'node:crypto';

import type { BlobCallOptions, BlobClient, BlobEntry, BlobPutOptions } from './blob-store.ts';
import { BlobExistsError, BlobPreconditionError, BlobStaleReadError } from './blob-store.ts';
import type { PostgresConnectionEndpoint } from './postgres-connection.ts';
import { postgresConnectionOptions } from './postgres-connection.ts';
import { isSafeKey } from './seed.ts';

const TABLE = 'turboslide_blobs';
const BUN_SQL_MODULE = 'bun';

type SqlQuery<T> = Promise<T> & {
  cancel: () => SqlQuery<T>;
};

type SqlClient = {
  <T = unknown>(strings: TemplateStringsArray, ...values: unknown[]): SqlQuery<T>;
  array: (values: readonly unknown[], typeNameOrTypeId?: number | string) => unknown;
  close: (options?: { timeout?: number }) => Promise<void>;
  connect: () => Promise<SqlClient>;
};

type SqlConstructor = new (
  connectionString: string | URL,
  options?: {
    connectionTimeout?: number;
    idleTimeout?: number;
    max?: number;
    password?: () => Promise<string>;
    database?: string;
  },
) => SqlClient;

type BunSqlModule = {
  SQL: SqlConstructor;
};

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

async function query<T>(pending: SqlQuery<T>, options: BlobCallOptions | undefined): Promise<T> {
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
 * Opens the PostgreSQL byte store used by BlobStore and creates its table when absent.
 * The URL is validated before Bun opens a connection so usage errors never echo credentials.
 */
export async function postgresBlobClient(
  source: string | PostgresConnectionEndpoint,
): Promise<PostgresBlobClient> {
  const connection =
    typeof source === 'string'
      ? { url: validatePostgresUrl(source) }
      : await postgresConnectionOptions(source);
  const { SQL } = (await import(BUN_SQL_MODULE)) as BunSqlModule;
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
    await sql`
      CREATE TABLE IF NOT EXISTS turboslide_blobs (
        pathname TEXT PRIMARY KEY,
        body BYTEA NOT NULL,
        version TEXT NOT NULL,
        content_type TEXT,
        uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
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
        FROM turboslide_blobs
        WHERE LEFT(pathname, LENGTH(${prefix})) = ${prefix}
        ORDER BY pathname
      `,
      options,
    );
    return rows.map(entryOf);
  };

  return {
    location: connectionLocation(connection.url),
    async head(pathname, options) {
      const safe = pathnameOf(pathname);
      const rows = await query<EntryRow[]>(
        sql<EntryRow[]>`
          SELECT
            pathname,
            OCTET_LENGTH(body)::INTEGER AS size,
            version,
            uploaded_at
          FROM turboslide_blobs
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
          FROM turboslide_blobs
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
            INSERT INTO turboslide_blobs (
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
            UPDATE turboslide_blobs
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
            INSERT INTO turboslide_blobs (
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
        sql`DELETE FROM turboslide_blobs WHERE pathname = ANY(${sql.array(safe, 'TEXT')})`,
        options,
      );
    },
    async close() {
      await sql.close({ timeout: 5 });
    },
  };
}
