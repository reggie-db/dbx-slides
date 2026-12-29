import { afterEach, describe, expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildRunOutputSchema } from '@turboslide/schema/actions';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { assetSchema } from '@turboslide/schema/assets';
import { workedDocument } from '@turboslide/schema/fixtures';
import { startServer } from '../src/server.ts';
import { assetBase, exportDownloadPath, VIEWER_PATHS, VIEWER_USER_HEADER } from '../src/shared.ts';

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAYCAIAAAAzn+mLAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAQUlEQVRIie2WQQkAQAzDpqVeKyn+TsWxPQITUEJTNqSnbtYTYKBKKHYILev6/OAwVkKxQ2hZ10cIH7RKKHaIz5Y9PXEeW7TpnvMAAAAASUVORK5CYII=';
const adminUrl = process.env.TURBOSLIDE_TEST_POSTGRES_URL;
const cleanup: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

async function seedDeck() {
  const root = await mkdtemp(join(tmpdir(), 'dbx-slides-assets-'));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'decks', 'first');
  const fixture = workedDocument();
  await mkdir(join(directory, 'slides'), { recursive: true });
  await writeFile(
    join(directory, 'deck.json'),
    JSON.stringify({
      ...fixture.deck,
      id: 'first',
      assets: {},
      sections: [{ id: 'brand', name: 'Brand', slideIds: ['title'] }],
    }),
  );
  await writeFile(join(directory, 'slides/title.json'), JSON.stringify(fixture.slides.title));
  return { root, directory };
}

async function connect(server: Awaited<ReturnType<typeof startServer>>, user: string) {
  const client = new Client({ name: 'asset-test', version: '0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${VIEWER_PATHS.mcp}?deck=first`, server.url), {
      requestInit: { headers: { [VIEWER_USER_HEADER]: user } },
    }),
  );
  cleanup.push(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return {
      error: result.isError === true ? JSON.stringify(result.content) : undefined,
      data: result.structuredContent as Record<string, unknown>,
      content: result.content as { type: string }[],
    };
  };
  const revision = async () => (await call('deck_get_info')).data.revision as number;
  return { client, call, revision };
}

/** Adds a logo as one user, then reads it from a second server that has an empty local mirror. */
async function persistsAcrossInstances(
  storage: Partial<Parameters<typeof startServer>[0]>,
  { root, directory }: { root: string; directory: string },
) {
  const user = 'alice@example.com';
  const boot = async (name: string) => {
    const server = await startServer({
      directory,
      port: 0,
      stateDir: join(root, name),
      ...storage,
    });
    const stop = async () => {
      await server.stop(true);
      await server.closeStorage();
    };
    cleanup.push(stop);
    return server;
  };
  const alice = await connect(await boot('state-one'), user);
  const added = await alice.call('deck_asset_add', {
    id: 'acme-logo',
    file: PNG,
    role: 'logo',
    alt: 'Acme logo',
    license: 'Trademark, used with permission',
    sourceUrl: 'https://example.com/brand',
    baseRevision: await alice.revision(),
  });
  expect(added.error).toBeUndefined();
  const asset = assetSchema.parse(added.data);
  expect(asset.source).toMatchObject({ kind: 'photo', origin: 'https://example.com/brand' });
  const marked = await alice.call('deck_brand_set', {
    path: '/mark',
    value: { kind: 'picture', assetId: 'acme-logo' },
    baseRevision: await alice.revision(),
  });
  expect(marked.error).toBeUndefined();

  const second = await boot('state-two');
  const again = await connect(second, user);
  const rendered = await again.call('deck_render', { slideIds: ['title'], themes: ['light'] });
  expect(rendered.error).toBeUndefined();
  expect(rendered.data.records).toMatchObject([{ slideId: 'title', pageErrors: [] }]);
  expect(rendered.content.some(({ type }) => type === 'image')).toBe(true);

  const file = 'neutral' in asset.twins ? asset.twins.neutral : asset.twins.light;
  const headers = { [VIEWER_USER_HEADER]: user };
  const served = await fetch(new URL(`${assetBase('first', user)}${file}`, second.url), {
    headers,
  });
  expect(served.status).toBe(200);
  const bytes = Buffer.from(await served.arrayBuffer());
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  const inline = `data:image/png;base64,${bytes.toString('base64')}`;
  const viewer = await fetch(new URL(`${VIEWER_PATHS.viewer}?deck=first`, second.url), { headers });
  expect(await viewer.text()).toContain(inline);
  const built = await again.call('deck_build', { out: 'deck.html', quality: 92 });
  expect(built.error).toBeUndefined();
  const download = await fetch(
    new URL(
      exportDownloadPath('first', buildRunOutputSchema.parse(built.data).path, user),
      second.url,
    ),
    { headers },
  );
  expect(await download.text()).toContain(inline);
  const pptx = await again.call('deck_export', {
    format: 'pptx',
    mode: 'native',
    theme: ['light'],
  });
  expect(pptx.error).toBeUndefined();
  expect(pptx.data.passed).toBe(true);

  const bob = await connect(second, 'bob@example.com');
  expect((await bob.call('deck_brand_get')).data).toMatchObject({ own: false, brand: {} });
  const denied = await fetch(
    new URL(`${assetBase('first', 'bob@example.com')}${file}`, second.url),
    { headers: { [VIEWER_USER_HEADER]: 'bob@example.com' } },
  );
  expect(denied.status).toBe(404);
}

describe('assets, brand kit and templates on the embedded server', () => {
  test('an added logo persists, renders, exports and stays with its user (disk storage)', async () => {
    const seed = await seedDeck();
    await persistsAcrossInstances({ fileStorageDir: join(seed.root, 'storage') }, seed);
  });

  test.skipIf(adminUrl === undefined)(
    'an added logo persists, renders, exports and stays with its user (PostgreSQL)',
    async () => {
      const seed = await seedDeck();
      const schema = `slides_assets_${randomBytes(6).toString('hex')}`;
      cleanup.push(async () => {
        const admin = new Bun.SQL(adminUrl!, { max: 1 });
        await admin.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
        await admin.close();
      });
      await persistsAcrossInstances(
        { postgresConnectionUri: adminUrl, postgresSchema: schema },
        seed,
      );
    },
  );

  test('refuses paths, private hosts, SVG, reused ids and source replacement without writing', async () => {
    const { root, directory } = await seedDeck();
    const server = await startServer({ directory, port: 0, fileStorageDir: join(root, 'storage') });
    cleanup.push(async () => {
      await server.stop(true);
      await server.closeStorage();
    });
    const alice = await connect(server, 'alice');
    const base = { role: 'logo', alt: 'Logo' };
    const before = await alice.revision();
    const secret = join(root, 'secret.png');
    await writeFile(secret, Buffer.from(PNG.split(',')[1]!, 'base64'));
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}`;
    for (const [input, message] of [
      [{ file: secret }, 'file paths are not accepted'],
      [{ file: `file://${secret}` }, 'file paths are not accepted'],
      [{ url: 'http://127.0.0.1/logo.png' }, 'fetched from these sites only'],
      [{ url: 'http://169.254.169.254/latest' }, 'fetched from these sites only'],
      [{ file: svg }, 'svg is not accepted'],
      [{ file: PNG, replaceSource: 'other' }, 'not supported here'],
    ] as const) {
      const refused = await alice.call('deck_asset_add', {
        ...base,
        ...input,
        baseRevision: before,
      });
      expect(refused.error, message).toContain(message);
      expect(refused.error).not.toContain(secret);
    }
    const background = await alice.call('deck_set_slide_background_picture', {
      slideIds: ['title'],
      file: secret,
      baseRevision: before,
    });
    expect(background.error).toContain('file paths are not accepted');
    expect(await alice.revision()).toBe(before);

    const first = { ...base, id: 'logo', file: PNG, baseRevision: before };
    expect((await alice.call('deck_asset_add', first)).error).toBeUndefined();
    const reused = await alice.call('deck_asset_add', {
      ...first,
      baseRevision: await alice.revision(),
    });
    expect(reused.error).toContain('already exists');
  });

  test('places a dithered background picture on a converted slide and writes its variants', async () => {
    const { root, directory } = await seedDeck();
    const server = await startServer({ directory, port: 0, fileStorageDir: join(root, 'storage') });
    cleanup.push(async () => {
      await server.stop(true);
      await server.closeStorage();
    });
    const { call, revision } = await connect(server, 'alice');
    const placed = await call('deck_set_slide_background_picture', {
      slideIds: ['title'],
      file: PNG,
      alt: 'Backdrop',
      dither: { pattern: 'bayer8', black: 120, white: 230, gamma: 0.9 },
      baseRevision: await revision(),
    });
    expect(placed.error).toBeUndefined();
    const written = await call('deck_materialize_pictures', {
      slideIds: 'all',
      baseRevision: await revision(),
    });
    expect(written.error).toBeUndefined();
    expect(written.data).toMatchObject({
      written: [{ assetId: placed.data.assetId }],
      missing: [],
    });
    const rendered = await call('deck_render', { slideIds: ['title'], themes: ['light'] });
    expect(rendered.data.records).toMatchObject([{ slideId: 'title', pageErrors: [] }]);
    const built = await call('deck_build', { out: 'deck.html' });
    expect(built.error).toBeUndefined();
    expect(buildRunOutputSchema.parse(built.data).assertions.every((row) => row.passed)).toBe(true);
  });

  test('sets, resets and guards the brand kit, with edit approval metadata', async () => {
    const { root, directory } = await seedDeck();
    const server = await startServer({ directory, port: 0, fileStorageDir: join(root, 'storage') });
    cleanup.push(async () => {
      await server.stop(true);
      await server.closeStorage();
    });
    const { client, call, revision } = await connect(server, 'alice');
    const { tools } = await client.listTools();
    const tool = (name: string) => tools.find((entry) => entry.name === name);
    for (const name of ['deck_asset_add', 'deck_brand_set']) {
      expect(tool(name)?.annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false,
      });
      expect(tool(name)?._meta?.['turboslide.dev/approval-scope']).toBe('deck-edit');
    }
    expect(tool('deck_brand_reset')?.annotations?.destructiveHint).toBe(true);
    for (const name of ['deck_asset_capture', 'deck_asset_dither', 'deck_capture_material'])
      expect(tool(name)).toBeUndefined();

    const start = await revision();
    const input = { path: '/colors/light/primary', value: '#b52285', baseRevision: start };
    expect((await call('deck_brand_set', input)).data).toMatchObject({ revision: start + 1 });
    expect((await call('deck_brand_set', input)).error).toContain('currentRevision');
    expect((await call('deck_brand_get')).data).toMatchObject({
      own: true,
      brand: { colors: { light: { primary: '#b52285' } } },
    });
    expect((await call('deck_brand_reset', { baseRevision: start + 1 })).data.changed).toBe(true);
    expect((await call('deck_brand_get')).data.own).toBe(false);
    expect((await call('deck_fonts_list')).data.fonts).toContainEqual(
      expect.objectContaining({ id: 'inter' }),
    );
  });
});
