import { expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { DEFAULT_POSTGRES_BLOB_SCHEMA, postgresBlobClient } from '@turboslide/store/blob-postgres';
import { postgresConnectionOptions } from '@turboslide/store/postgres-connection';
import { workedDocument } from '@turboslide/schema/fixtures';
import { DEFAULT_SERVER_DECK, VIEWER_PATHS, VIEWER_USER_HEADER } from '../src/shared.ts';
import { startServer } from '../src/server.ts';

const adminUrl = process.env.TURBOSLIDE_TEST_POSTGRES_URL;

test.skipIf(adminUrl === undefined)(
  'uses one host-provisioned schema across owner and service roles before MCP becomes ready',
  async () => {
    const admin = new Bun.SQL(adminUrl!, { max: 1 });
    const id = `slides_restricted_${randomBytes(8).toString('hex')}`;
    const other = `${id}_other`;
    const password = randomBytes(32).toString('hex');
    const schema = 'presentation_storage';
    const root = await mkdtemp(join(tmpdir(), 'slides-restricted-integration-'));
    const target = new URL(adminUrl!);
    target.pathname = `/${id}`;
    target.searchParams.set('sslmode', 'disable');
    let database: Bun.SQL | undefined;
    let viewer: Awaited<ReturnType<typeof startServer>> | undefined;
    let first: Awaited<ReturnType<typeof postgresBlobClient>> | undefined;
    let second: Awaited<ReturnType<typeof postgresBlobClient>> | undefined;
    let mcp: Client | undefined;
    let transport: StreamableHTTPClientTransport | undefined;
    try {
      await admin.unsafe(`CREATE ROLE ${id} LOGIN PASSWORD '${password}'`);
      await admin.unsafe(`CREATE ROLE ${other} LOGIN PASSWORD '${password}'`);
      await admin.unsafe(`CREATE DATABASE ${id}`);
      database = new Bun.SQL(target);
      await database.unsafe(`GRANT CREATE ON DATABASE ${id} TO ${id}`);
      await database.unsafe(`CREATE SCHEMA ${schema} AUTHORIZATION ${id}`);
      await database.unsafe(`GRANT USAGE, CREATE ON SCHEMA ${schema} TO ${other}`);
      await database.unsafe(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${id} IN SCHEMA ${schema} GRANT ALL ON TABLES TO ${other}`,
      );
      await database`CREATE TABLE public.turboslide_blobs (private_value TEXT)`;
      const [rights] = await database`
        SELECT has_schema_privilege(${id}, 'public', 'CREATE') AS create,
          has_table_privilege(${id}, 'public.turboslide_blobs', 'SELECT') AS read
      `;
      expect(rights).toEqual({ create: false, read: false });
      target.username = id;
      target.password = password;
      first = await postgresBlobClient(target.toString(), { schema });
      const pathname = 'decks/first/deck.json';
      const bytes = new TextEncoder().encode('{"title":"private app deck"}');
      await first.put(pathname, bytes, { overwrite: true });
      expect((await first.get(pathname))?.bytes).toEqual(bytes);
      expect(await first.list('decks/')).toHaveLength(1);
      await first.put(pathname, bytes, {
        overwrite: true,
        ifMatch: (await first.head(pathname))!.version,
      });
      target.username = other;
      second = await postgresBlobClient(target.toString(), { schema });
      expect((await second.get(pathname))?.bytes).toEqual(bytes);
      expect(second.location).toBe(first.location);
      await expect(
        postgresBlobClient(target.toString(), { schema: 'unprovisioned_storage' }),
      ).rejects.toThrow();
      await second.del([pathname]);
      expect(await first.get(pathname)).toBeNull();
      await second.put(pathname, bytes, { overwrite: true });
      expect((await first.get(pathname))?.bytes).toEqual(bytes);
      viewer = await startServer({
        directory: resolve(import.meta.dir, '../../..', DEFAULT_SERVER_DECK),
        port: 0,
        stateDir: root,
        postgresConnectionUri: target.toString(),
        postgresSchema: schema,
      });
      const health = await fetch(new URL(VIEWER_PATHS.health, viewer.url));
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({ status: 'ok', mcp: true });
      transport = new StreamableHTTPClientTransport(
        new URL(`${VIEWER_PATHS.mcp}?deck=dbx-tools`, viewer.url),
        { requestInit: { headers: { [VIEWER_USER_HEADER]: 'restricted-user' } } },
      );
      mcp = new Client({ name: 'restricted-postgres-test', version: '0.0.0' });
      await mcp.connect(transport);
      expect((await mcp.listTools()).tools.some((tool) => tool.name === 'deck_list')).toBe(true);
      const decks = await mcp.callTool({ name: 'deck_list', arguments: {} });
      expect(decks.isError).toBeFalsy();
      expect(decks.structuredContent).toMatchObject({
        items: expect.arrayContaining([expect.objectContaining({ id: 'dbx-tools' })]),
      });
    } finally {
      await transport?.terminateSession().catch(() => undefined);
      await mcp?.close();
      await viewer?.stop(true);
      await viewer?.closeStorage();
      await first?.close();
      await second?.close();
      await database?.close();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${id} WITH (FORCE)`);
      await admin.unsafe(`DROP ROLE IF EXISTS ${id}`);
      await admin.unsafe(`DROP ROLE IF EXISTS ${other}`);
      await admin.close();
      await rm(root, { recursive: true, force: true });
    }
  },
);

test.skipIf(adminUrl === undefined)(
  'refreshes rotating passwords on every physical Bun PostgreSQL connection',
  async () => {
    const admin = new Bun.SQL(adminUrl!, { max: 1 });
    const id = `slides_endpoint_${randomBytes(8).toString('hex')}`;
    const serviceRole = `${id}_service`;
    const servicePassword = randomBytes(32).toString('hex');
    const root = await mkdtemp(join(tmpdir(), 'slides-endpoint-integration-'));
    const token = randomBytes(32).toString('hex');
    const target = new URL(adminUrl!);
    target.username = id;
    target.pathname = `/${id}`;
    target.searchParams.set('sslmode', 'disable');
    let password = randomBytes(32).toString('hex');
    let credentialRequests = 0;
    let sql: InstanceType<typeof Bun.SQL> | undefined;
    let blob: Awaited<ReturnType<typeof postgresBlobClient>> | undefined;
    let broker: ReturnType<typeof Bun.serve> | undefined;
    let viewer: Awaited<ReturnType<typeof startServer>> | undefined;
    try {
      await admin.unsafe(`CREATE ROLE ${id} LOGIN PASSWORD '${password}'`);
      await admin.unsafe(`CREATE ROLE ${serviceRole} LOGIN PASSWORD '${servicePassword}'`);
      await admin.unsafe(`CREATE DATABASE ${id} OWNER ${id}`);
      broker = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(request) {
          if (
            request.method !== 'POST' ||
            new URL(request.url).pathname !== '/api/lakebase/connection' ||
            request.headers.get('Authorization') !== `Bearer ${token}` ||
            request.headers.has('X-Dbx-Tools-Lakebase-Authorization')
          ) {
            return new Response(null, { status: 401 });
          }
          expect(await request.json()).toEqual({});
          target.password = password;
          credentialRequests += 1;
          return Response.json({
            host: target.hostname,
            port: Number(target.port),
            database: id,
            user: id,
            password,
            sslmode: 'disable',
            uri: target.toString(),
          });
        },
      });
      const config = {
        url: new URL('/api/lakebase/connection', broker.url).toString(),
        bearerToken: token,
      };
      const options = await postgresConnectionOptions(config);
      const oldPath = 'decks/existing/deck.json';
      const oldBytes = new TextEncoder().encode('{"title":"existing presentation"}');
      const conflictPath = 'migration/conflict';
      const destinationBytes = new TextEncoder().encode('newer destination');
      const legacy = new Bun.SQL(target);
      try {
        await legacy`
          CREATE TABLE public.turboslide_blobs (
            pathname TEXT PRIMARY KEY, body BYTEA NOT NULL, version TEXT NOT NULL,
            content_type TEXT, uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `;
        await legacy`INSERT INTO public.turboslide_blobs (pathname, body, version)
          VALUES (${oldPath}, ${oldBytes}, 'existing')`;
        await legacy`INSERT INTO public.turboslide_blobs (pathname, body, version)
          VALUES (${conflictPath}, ${oldBytes}, 'old conflict')`;
      } finally {
        await legacy.close();
      }
      const databaseUrl = new URL(adminUrl!);
      databaseUrl.pathname = `/${id}`;
      const database = new Bun.SQL(databaseUrl);
      try {
        await database.unsafe(`CREATE SCHEMA ${DEFAULT_POSTGRES_BLOB_SCHEMA} AUTHORIZATION ${id}`);
        await database.unsafe(
          `GRANT USAGE, CREATE ON SCHEMA ${DEFAULT_POSTGRES_BLOB_SCHEMA} TO ${serviceRole}`,
        );
        await database.unsafe(
          `ALTER DEFAULT PRIVILEGES FOR ROLE ${serviceRole} IN SCHEMA ${DEFAULT_POSTGRES_BLOB_SCHEMA} GRANT ALL ON TABLES TO ${id}`,
        );
        await database.unsafe(
          `ALTER DEFAULT PRIVILEGES FOR ROLE ${id} IN SCHEMA ${DEFAULT_POSTGRES_BLOB_SCHEMA} GRANT ALL ON TABLES TO ${serviceRole}`,
        );
      } finally {
        await database.close();
      }
      // A service-principal-first launch must not prevent the owner from
      // importing existing storage when it later connects.
      const serviceUrl = new URL(target);
      serviceUrl.username = serviceRole;
      serviceUrl.password = servicePassword;
      const service = await postgresBlobClient(serviceUrl.toString());
      try {
        expect(await service.get(oldPath)).toBeNull();
        await service.put(conflictPath, destinationBytes, { overwrite: true });
      } finally {
        await service.close();
      }
      sql = new Bun.SQL(options.url, {
        database: options.database,
        password: options.password,
        max: 2,
      });
      const first = await sql.reserve();
      try {
        expect(await first`SELECT current_user AS name`).toEqual([{ name: id }]);
        password = randomBytes(32).toString('hex');
        await admin.unsafe(`ALTER ROLE ${id} PASSWORD '${password}'`);
        const second = await sql.reserve();
        try {
          expect(await second`SELECT current_user AS name`).toEqual([{ name: id }]);
          expect(credentialRequests).toBe(3);
        } finally {
          second.release();
        }
      } finally {
        first.release();
      }
      await sql.close();
      sql = undefined;

      password = randomBytes(32).toString('hex');
      await admin.unsafe(`ALTER ROLE ${id} PASSWORD '${password}'`);
      const beforeBlob = credentialRequests;
      blob = await postgresBlobClient(config);
      expect(credentialRequests).toBeGreaterThanOrEqual(beforeBlob + 2);
      expect((await blob.get(oldPath))?.bytes).toEqual(oldBytes);
      expect((await blob.get(conflictPath))?.bytes).toEqual(destinationBytes);
      const shared = await postgresBlobClient(serviceUrl.toString());
      try {
        expect((await shared.get(oldPath))?.bytes).toEqual(oldBytes);
      } finally {
        await shared.close();
      }
      expect(blob.location).toEndWith(`#${DEFAULT_POSTGRES_BLOB_SCHEMA}.turboslide_blobs`);
      expect(blob.location).not.toContain(id + ':');
      const pathname = 'users/rotation-test/decks/first/deck.json';
      const bytes = new TextEncoder().encode('{"title":"rotating credentials"}');
      await blob.put(pathname, bytes, { overwrite: true });
      expect((await blob.get(pathname))?.bytes).toEqual(bytes);
      expect(credentialRequests).toBeGreaterThanOrEqual(beforeBlob + 2);
      await blob.del([pathname]);
      await blob.del([oldPath]);
      await blob.close();
      blob = undefined;
      blob = await postgresBlobClient(config);
      // The one-time import never resurrects data deleted from shared storage.
      expect(await blob.get(oldPath)).toBeNull();
      await blob.close();
      blob = undefined;

      const fixture = workedDocument();
      const directory = join(root, 'decks', 'first');
      await mkdir(join(directory, 'slides'), { recursive: true });
      await writeFile(
        join(directory, 'deck.json'),
        JSON.stringify({
          ...fixture.deck,
          id: 'first',
          title: 'Connection endpoint integration',
          assets: {},
          sections: [{ id: 'brand', name: 'Brand', slideIds: ['title', 'thesis'] }],
        }),
      );
      for (const slide of ['title', 'thesis']) {
        await writeFile(
          join(directory, 'slides', `${slide}.json`),
          JSON.stringify(fixture.slides[slide]),
        );
      }
      viewer = await startServer({
        directory,
        port: 0,
        stateDir: join(root, 'state'),
        postgresConnectionEndpoint: config,
      });
      expect(viewer.storage).toBe('postgres');
      const documentUrl = new URL(`${VIEWER_PATHS.document}?deck=first`, viewer.url);
      const headers = { [VIEWER_USER_HEADER]: 'endpoint-user' };
      const document = await fetch(documentUrl, { headers });
      expect(document.status).toBe(200);
      const before = await document.json();
      expect(before.deck.title).toBe('Connection endpoint integration');
      const saved = await fetch(
        new URL(`${VIEWER_PATHS.actions}slide.update?deck=first`, viewer.url),
        {
          method: 'POST',
          headers: {
            ...headers,
            Origin: viewer.url.origin,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            slideId: 'title',
            mutations: [
              {
                op: 'slide.set',
                slideId: 'title',
                path: '/heading',
                value: 'Saved using connection endpoint',
              },
            ],
            baseRevision: before.deck.revision,
          }),
        },
      );
      expect(saved.status).toBe(200);
      const readBack = await fetch(documentUrl, { headers });
      expect((await readBack.json()).slides.title.heading).toBe('Saved using connection endpoint');
    } finally {
      await viewer?.stop(true);
      await viewer?.closeStorage();
      await blob?.close();
      await sql?.close({ timeout: 0 });
      await broker?.stop(true);
      await admin.unsafe(`DROP DATABASE IF EXISTS ${id} WITH (FORCE)`);
      await admin.unsafe(`DROP ROLE IF EXISTS ${id}`);
      await admin.unsafe(`DROP ROLE IF EXISTS ${serviceRole}`);
      await admin.close();
      await rm(root, { recursive: true, force: true });
    }
  },
);
