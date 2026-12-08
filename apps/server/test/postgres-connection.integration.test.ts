import { expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { postgresBlobClient } from '@turboslide/store/blob-postgres';
import { postgresConnectionOptions } from '@turboslide/store/postgres-connection';
import { workedDocument } from '@turboslide/schema/fixtures';
import { VIEWER_PATHS, VIEWER_USER_HEADER } from '../src/shared.ts';
import { startServer } from '../src/server.ts';

const adminUrl = process.env.TURBOSLIDE_TEST_POSTGRES_URL;

test.skipIf(adminUrl === undefined)(
  'refreshes rotating passwords on every physical Bun PostgreSQL connection',
  async () => {
    const admin = new Bun.SQL(adminUrl!, { max: 1 });
    const id = `slides_endpoint_${randomBytes(8).toString('hex')}`;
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
      expect(blob.location).not.toContain(id + ':');
      const pathname = 'users/rotation-test/decks/first/deck.json';
      const bytes = new TextEncoder().encode('{"title":"rotating credentials"}');
      await blob.put(pathname, bytes, { overwrite: true });
      expect((await blob.get(pathname))?.bytes).toEqual(bytes);
      expect(credentialRequests).toBeGreaterThanOrEqual(beforeBlob + 2);
      await blob.del([pathname]);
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
      await admin.close();
      await rm(root, { recursive: true, force: true });
    }
  },
);
