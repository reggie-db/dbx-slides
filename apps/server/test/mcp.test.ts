import { afterEach, expect, spyOn, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SESSION_HEADER } from '@turboslide/mcp/http';
import { workedDocument } from '@turboslide/schema/fixtures';
import { startServer } from '../src/server.ts';
import { VIEWER_PATHS, VIEWER_USER_HEADER } from '../src/shared.ts';

const cleanup: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'dbx-slides-mcp-'));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'decks', 'first');
  const original = workedDocument();
  const deck = {
    ...original.deck,
    id: 'first',
    title: 'MCP test',
    assets: {},
    sections: [{ id: 'brand', name: 'Brand', slideIds: ['title', 'thesis'] }],
  };
  await mkdir(join(directory, 'slides'), { recursive: true });
  await writeFile(join(directory, 'deck.json'), JSON.stringify(deck));
  for (const id of deck.sections[0]!.slideIds) {
    await writeFile(join(directory, 'slides', `${id}.json`), JSON.stringify(original.slides[id]));
  }
  const server = await startServer({
    directory,
    port: 0,
    fileStorageDir: join(root, 'storage'),
    basePath: '/mounted',
  });
  cleanup.push(async () => {
    await server.stop(true);
    await server.closeStorage();
  });
  const url = new URL(`.${VIEWER_PATHS.mcp}?deck=first`, server.baseUrl);
  return { server, url, directory, deck };
}

async function connect(url: URL, user: string) {
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { [VIEWER_USER_HEADER]: user } },
  });
  const client = new Client({ name: 'standalone-mcp-test', version: '0.0.0' });
  await client.connect(transport);
  cleanup.push(async () => {
    await transport.terminateSession().catch(() => undefined);
    await client.close();
  });
  return { client, transport };
}

function listRequest(url: URL, user: string, sessionId: string, method = 'POST') {
  return fetch(url, {
    method,
    headers: {
      [VIEWER_USER_HEADER]: user,
      [SESSION_HEADER]: sessionId,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    ...(method === 'POST'
      ? { body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) }
      : {}),
  });
}

test('exposes native MCP tools and resources over the mounted loopback listener', async () => {
  const { url, server, deck } = await fixture();
  expect(server.hostname).toBe('127.0.0.1');
  expect(server.port).toBeGreaterThan(0);
  expect((await fetch(new URL(VIEWER_PATHS.mcp, server.url))).status).toBe(404);
  const { client } = await connect(url, 'alice');
  const { tools } = await client.listTools();
  expect(tools.length).toBeGreaterThan(30);
  expect(tools.some(({ name }) => name === 'list_skills')).toBe(true);
  expect(tools.some(({ name }) => name === 'deck_render')).toBe(true);
  expect(tools.some(({ name }) => name === 'deck_sheet')).toBe(true);
  const skills = await client.callTool({ name: 'list_skills', arguments: {} });
  expect(JSON.stringify(skills)).toContain('dbx-slides-business-value');
  expect(JSON.stringify(skills)).toContain('dbx-slides-authoring');
  expect(JSON.stringify(skills)).not.toContain('turboslide-studio');
  const authoring = await client.callTool({
    name: 'get_skill',
    arguments: { name: 'dbx-slides-authoring' },
  });
  expect(authoring.isError).not.toBe(true);
  expect(JSON.stringify(authoring)).toContain('references/workflow.md');
  expect(tools.find((tool) => tool.name === 'deck_list')?.annotations?.readOnlyHint).toBe(true);
  expect(tools.find((tool) => tool.name === 'deck_rename')?.annotations?.readOnlyHint).toBe(false);
  expect(tools.find((tool) => tool.name === 'deck_rename')?.inputSchema.required).toContain(
    'baseRevision',
  );
  expect(tools.some((tool) => tool.name === 'deck_goto_slide')).toBe(false);
  for (const name of ['deck_get_info', 'deck_list_slides', 'deck_get_slide']) {
    expect(tools.find((tool) => tool.name === name)?.annotations?.readOnlyHint).toBe(true);
  }
  const info = await client.callTool({ name: 'deck_get_info', arguments: {} });
  expect(info.isError).toBeFalsy();
  expect(info.structuredContent).toMatchObject({
    id: 'first',
    revision: deck.revision,
    counts: { slides: 2 },
  });
  const rows = await client.callTool({ name: 'deck_list_slides', arguments: {} });
  expect(rows.isError).toBeFalsy();
  expect(rows.structuredContent).toMatchObject({
    count: 2,
    items: [
      { id: 'title', n: 1 },
      { id: 'thesis', n: 2 },
    ],
  });
  const detail = await client.callTool({
    name: 'deck_get_slide',
    arguments: { slideId: 'thesis' },
  });
  expect(detail.isError).toBeFalsy();
  expect(detail.structuredContent).toMatchObject({ slide: { id: 'thesis' }, n: 2 });
  const manifest = await client.readResource({ uri: 'deck://manifest' });
  expect(manifest.contents[0]).toMatchObject({
    mimeType: 'application/json',
    text: expect.stringContaining('"id": "first"'),
  });
  const slide = await client.readResource({ uri: 'deck://slides/thesis' });
  expect(slide.contents[0]).toMatchObject({ text: expect.stringContaining('"id": "thesis"') });
});

test('renders slides and contact sheets through the native MCP server', async () => {
  const { url } = await fixture();
  const { client } = await connect(url, 'alice');
  const rendered = await client.callTool({
    name: 'deck_render',
    arguments: { slideIds: ['title'], themes: ['light'], scale: 1, format: 'png' },
  });
  expect(rendered.isError).toBeFalsy();
  expect(rendered.structuredContent).toMatchObject({
    records: [{ slideId: 'title', theme: 'light' }],
  });
  expect(rendered.content).toEqual(
    expect.arrayContaining([expect.objectContaining({ type: 'image', mimeType: 'image/png' })]),
  );

  const renderResource = await client.readResource({ uri: 'deck://render/title/light' });
  expect(renderResource.contents).toEqual(
    expect.arrayContaining([expect.objectContaining({ mimeType: 'image/png' })]),
  );

  const jpeg = await client.callTool({
    name: 'deck_render',
    arguments: { slideIds: ['title'], themes: ['light'], scale: 1, format: 'jpg' },
  });
  expect(jpeg.content).toEqual(
    expect.arrayContaining([expect.objectContaining({ type: 'image', mimeType: 'image/jpeg' })]),
  );

  const sheet = await client.callTool({
    name: 'deck_sheet',
    arguments: { slideIds: ['title'], themes: ['light'], cols: 1, thumb: 320 },
  });
  expect(sheet.isError).toBeFalsy();
  expect(sheet.structuredContent).toMatchObject({
    sheets: [{ theme: 'light', cells: [{ slideId: 'title', n: 1 }] }],
  });
  expect(sheet.content).toEqual(
    expect.arrayContaining([expect.objectContaining({ type: 'image', mimeType: 'image/png' })]),
  );

  const sheetResource = await client.readResource({ uri: 'deck://sheet/light' });
  expect(sheetResource.contents).toEqual(
    expect.arrayContaining([expect.objectContaining({ mimeType: 'image/png' })]),
  );
  const mapResource = await client.readResource({ uri: 'deck://sheet/light/map' });
  expect(mapResource.contents[0]).toMatchObject({ text: expect.stringContaining('"title"') });
});

test('keeps earlier renders of the same revision when another slide is rendered', async () => {
  const { url } = await fixture();
  const { client } = await connect(url, 'alice');
  const render = (slideId: string, format: 'png' | 'jpg') =>
    client.callTool({
      name: 'deck_render',
      arguments: { slideIds: [slideId], themes: ['light'], scale: 1, format },
    });
  const cells = async () => {
    const sheet = await client.callTool({
      name: 'deck_sheet',
      arguments: { slideIds: ['title', 'thesis'], themes: ['light'], cols: 2, thumb: 320 },
    });
    expect(sheet.isError).toBeFalsy();
    const { sheets } = sheet.structuredContent as {
      sheets: { cells: { slideId: string }[] }[];
    };
    return sheets[0]!.cells.map((cell) => cell.slideId);
  };

  const [first, second] = await Promise.all([render('thesis', 'png'), render('title', 'jpg')]);
  expect(first.isError).toBeFalsy();
  // Each call still reports only what it rendered.
  expect(second.structuredContent).toMatchObject({ records: [{ slideId: 'title' }] });
  expect((second.structuredContent as { records: unknown[] }).records).toHaveLength(1);
  expect(await cells()).toEqual(['title', 'thesis']);
});

test('reports readiness after native MCP discovery and does not probe again after success', async () => {
  const { server } = await fixture();
  const health = new URL(`.${VIEWER_PATHS.health}`, server.baseUrl);
  const originalFetch = globalThis.fetch;
  const spy = spyOn(globalThis, 'fetch').mockImplementation(originalFetch);
  try {
    const responses = await Promise.all([
      originalFetch(health),
      originalFetch(health),
      originalFetch(health),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: 'ok', mcp: true });
    }
    const posted = spy.mock.calls
      .filter(([, init]) => init?.method === 'POST' && typeof init.body === 'string')
      .map(([, init]) => JSON.parse(init!.body as string) as { method: string });
    expect(posted.filter((body) => body.method === 'initialize')).toHaveLength(1);
    expect(posted.filter((body) => body.method === 'tools/list')).toHaveLength(1);
    expect(spy.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(true);
    const calls = spy.mock.calls.length;
    expect((await originalFetch(health)).status).toBe(200);
    expect((await originalFetch(health, { method: 'HEAD' })).status).toBe(200);
    expect(spy.mock.calls).toHaveLength(calls);
    expect((await originalFetch(health, { method: 'POST' })).status).toBe(405);
  } finally {
    spy.mockRestore();
  }
});

test('keeps readiness unavailable on MCP failure and retries the next health request', async () => {
  const { server } = await fixture();
  const health = new URL(`.${VIEWER_PATHS.health}`, server.baseUrl);
  const originalFetch = globalThis.fetch;
  const unavailable = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('MCP unavailable'));
  try {
    const response = await originalFetch(health);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'unavailable', mcp: false });
  } finally {
    unavailable.mockRestore();
  }
  const response = await originalFetch(health);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok', mcp: true });
});

test('native MCP writes and the editor use the same user-scoped store', async () => {
  const { url, server, directory, deck } = await fixture();
  const [alice, bob] = await Promise.all([connect(url, 'alice'), connect(url, 'bob')]);
  const renamed = await alice.client.callTool({
    name: 'deck_rename',
    arguments: { name: 'Alice deck', baseRevision: deck.revision },
  });
  expect(renamed.isError).toBeFalsy();
  expect(renamed.structuredContent).toMatchObject({
    title: 'Alice deck',
    revision: deck.revision + 1,
  });
  const info = await alice.client.callTool({ name: 'deck_get_info', arguments: {} });
  expect(info.isError).toBeFalsy();
  expect(info.structuredContent).toMatchObject({
    title: 'Alice deck',
    revision: deck.revision + 1,
  });
  const documentUrl = new URL(`.${VIEWER_PATHS.document}?deck=first`, server.baseUrl);
  const aliceDocument = await fetch(documentUrl, { headers: { [VIEWER_USER_HEADER]: 'alice' } });
  expect(await aliceDocument.json()).toMatchObject({ deck: { title: 'Alice deck' } });
  const bobManifest = await bob.client.readResource({ uri: 'deck://manifest' });
  expect(bobManifest.contents[0]).toMatchObject({
    text: expect.stringContaining(`"title": "${deck.title}"`),
  });
  expect(JSON.parse(await readFile(join(directory, 'deck.json'), 'utf8'))).toMatchObject({
    title: deck.title,
  });
  const stale = await alice.client.callTool({
    name: 'deck_rename',
    arguments: { name: 'Wrong revision', baseRevision: deck.revision },
  });
  expect(stale.isError).toBe(true);
  const versions = await alice.client.callTool({ name: 'deck_version_list', arguments: {} });
  expect(JSON.stringify(versions.structuredContent)).toContain('"principalId":"local:alice"');
  expect(JSON.stringify(versions.structuredContent)).toContain('"kind":"agent"');
});

test('refuses another user or deck on every session method without evicting its owner', async () => {
  const { url } = await fixture();
  const { client, transport } = await connect(url, 'alice');
  const sessionId = transport.sessionId!;
  for (const method of ['GET', 'POST', 'DELETE']) {
    const response = await listRequest(url, 'bob', sessionId, method);
    expect(response.status).toBe(403);
    await response.body?.cancel();
  }
  const otherDeck = new URL(url);
  otherDeck.searchParams.set('deck', 'another-deck');
  const crossDeck = await listRequest(otherDeck, 'alice', sessionId);
  expect(crossDeck.status).toBe(403);
  await crossDeck.body?.cancel();
  const unknown = await listRequest(url, 'alice', 'unknown-session');
  expect(unknown.status).toBe(404);
  await unknown.body?.cancel();
  expect((await client.listTools()).tools.length).toBeGreaterThan(30);
});

test('rejects foreign origins and releases native MCP sessions on storage shutdown', async () => {
  const { url, server } = await fixture();
  const { transport } = await connect(url, 'alice');
  const forbidden = await fetch(url, {
    method: 'POST',
    headers: {
      origin: 'https://foreign.example',
      [VIEWER_USER_HEADER]: 'alice',
      [SESSION_HEADER]: transport.sessionId!,
    },
  });
  expect(forbidden.status).toBe(403);
  await forbidden.body?.cancel();
  await server.closeStorage();
  const closed = await listRequest(url, 'alice', transport.sessionId!);
  expect(closed.status).toBe(404);
  await closed.body?.cancel();
});

test('authors a newly created deck through per-call targets without retargeting cached sessions', async () => {
  const { url, deck } = await fixture();
  const [alice, bob] = await Promise.all([connect(url, 'alice'), connect(url, 'bob')]);
  const created = await alice.client.callTool({
    name: 'deck_create',
    arguments: { name: 'Requested presentation', from: 'blank' },
  });
  expect(created.isError).toBeFalsy();
  const creation = created.structuredContent;
  if (
    typeof creation !== 'object' ||
    creation === null ||
    !('deckId' in creation) ||
    typeof creation.deckId !== 'string'
  )
    throw new Error('Missing created deck id');
  const targetDeck = creation.deckId;
  const target = await alice.client.callTool({ name: 'deck_get_info', arguments: { targetDeck } });
  expect(target.isError).toBeFalsy();
  expect(target.structuredContent).toMatchObject({ id: targetDeck, revision: 0 });
  const outline = await alice.client.callTool({
    name: 'deck_list_slides',
    arguments: { targetDeck },
  });
  expect(outline.isError).toBeFalsy();
  const info = target.structuredContent;
  if (typeof info !== 'object' || info === null || !('sections' in info))
    throw new Error('Missing deck info');
  const sections = info.sections;
  if (!Array.isArray(sections)) throw new Error('Missing target outline');
  const slideId = sections[0]?.slides?.[0]?.id;
  expect(typeof slideId).toBe('string');
  const written = await alice.client.callTool({
    name: 'deck_update_slide',
    arguments: {
      targetDeck,
      slideId,
      baseRevision: 0,
      mutations: [
        { op: 'slide.set', slideId, path: '/title', value: 'Requested presentation content' },
        { op: 'slide.set', slideId, path: '/heading', value: 'Requested presentation content' },
        { op: 'slide.set', slideId, path: '/lead', value: 'Content written to the created deck.' },
      ],
    },
  });
  expect(written.isError).toBeFalsy();
  expect(written.structuredContent).toMatchObject({
    revision: 1,
    slide: {
      title: 'Requested presentation content',
      heading: 'Requested presentation content',
      lead: 'Content written to the created deck.',
    },
  });
  const [final, original, otherUser] = await Promise.all([
    alice.client.callTool({ name: 'deck_get_info', arguments: { targetDeck } }),
    alice.client.callTool({ name: 'deck_get_info', arguments: {} }),
    bob.client.callTool({ name: 'deck_get_info', arguments: { targetDeck } }),
  ]);
  expect(final.structuredContent).toMatchObject({ id: targetDeck, revision: 1 });
  expect(original.structuredContent).toMatchObject({ id: 'first', revision: deck.revision });
  expect(otherUser.isError).toBe(true);
  const validation = await alice.client.callTool({
    name: 'deck_validate',
    arguments: { targetDeck },
  });
  expect(validation.isError).toBeFalsy();
  expect(validation.structuredContent).toMatchObject({ ok: true, revision: 1 });
  const second = await alice.client.callTool({
    name: 'deck_create',
    arguments: { name: 'Independent presentation', from: 'blank', targetDeck: null },
  });
  expect(second.isError).toBeFalsy();
  const secondCreation = second.structuredContent;
  if (
    typeof secondCreation !== 'object' ||
    secondCreation === null ||
    !('deckId' in secondCreation) ||
    typeof secondCreation.deckId !== 'string'
  )
    throw new Error('Missing second deck id');
  const concurrent = await Promise.all(
    [targetDeck, secondCreation.deckId, null, targetDeck].map((id) =>
      alice.client.callTool({ name: 'deck_get_info', arguments: { targetDeck: id } }),
    ),
  );
  for (const result of concurrent) expect(result.isError).toBeFalsy();
  expect(concurrent.map((result) => result.structuredContent)).toMatchObject([
    { id: targetDeck, revision: 1 },
    { id: secondCreation.deckId, revision: 0 },
    { id: 'first', revision: deck.revision },
    { id: targetDeck, revision: 1 },
  ]);
  const stale = await alice.client.callTool({
    name: 'deck_update_slide',
    arguments: {
      targetDeck,
      slideId,
      baseRevision: 0,
      mutations: [{ op: 'slide.set', slideId, path: '/title', value: 'Stale content' }],
    },
  });
  expect(stale.isError).toBe(true);
  expect(stale.content).toEqual([
    expect.objectContaining({
      type: 'text',
      text: expect.stringMatching(/"currentRevision":\s*1/),
    }),
  ]);
  const unknownField = await alice.client.callTool({
    name: 'deck_get_info',
    arguments: { targetDeck, deckId: 'first' },
  });
  expect(unknownField.isError).toBe(true);
  expect(JSON.stringify(unknownField.content)).toContain('unknown_field');
  for (const badTarget of ['does-not-exist', '../first', '']) {
    const denied = await alice.client.callTool({
      name: 'deck_get_info',
      arguments: { targetDeck: badTarget },
    });
    expect(denied.isError).toBe(true);
  }
  const unchanged = await alice.client.callTool({ name: 'deck_get_info', arguments: {} });
  expect(unchanged.structuredContent).toMatchObject({ id: 'first', revision: deck.revision });
  const preserved = await alice.client.callTool({
    name: 'deck_get_slide',
    arguments: { targetDeck, slideId },
  });
  expect(preserved.structuredContent).toMatchObject({
    slide: {
      title: 'Requested presentation content',
      heading: 'Requested presentation content',
      lead: 'Content written to the created deck.',
    },
  });
});

/** The structured result of a successful tool call. */
async function callTool<T>(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  return result.structuredContent as T;
}

type Outline = { revision: number; sections: { id: string; slides: { id: string }[] }[] };

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** A one-pixel PNG with other bytes than PIXEL. */
const OTHER_PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQUPjwHwADhAIgEL7FuQAAAABJRU5ErkJggg==';

const contentSlide = (id: string, asset?: string) => ({
  schemaVersion: 1,
  id,
  title: `Slide ${id}`,
  kind: 'content',
  layout: { type: 'freeform' },
  slots: {
    main: [
      { id: 'body', type: 'text', text: `Text of ${id}`, pos: { x: 90, y: 90, w: 600, h: 80 } },
      ...(asset === undefined
        ? []
        : [{ id: 'photo', type: 'picture', asset, pos: { x: 90, y: 300, w: 300, h: 300 } }]),
    ],
  },
});

test('adds a ten-slide section between existing sections and keeps every other slide', async () => {
  const { url } = await fixture();
  const { client } = await connect(url, 'alice');
  const before = await callTool<Outline>(client, 'deck_get_info', {});
  const kept = await callTool(client, 'deck_get_slide', { slideId: 'thesis' });
  const added = Array.from({ length: 10 }, (_, index) => `result-${index + 1}`);
  let { revision } = await callTool<Outline>(client, 'deck_set_sections', {
    baseRevision: before.revision,
    sections: [
      { id: 'brand', name: 'Brand', slideIds: ['title'] },
      { id: 'results', name: 'Results', slideIds: [] },
      { id: 'close', name: 'Close', slideIds: ['thesis'] },
    ],
  });
  for (const [index, id] of added.entries()) {
    ({ revision } = await callTool<Outline>(client, 'deck_insert_slide', {
      sectionId: 'results',
      slide: contentSlide(id),
      baseRevision: revision,
      ...(index === 0 ? {} : { after: added[index - 1] }),
    }));
  }
  const after = await callTool<Outline>(client, 'deck_get_info', {});
  expect(after.sections.map(({ id, slides }) => [id, slides.map((slide) => slide.id)])).toEqual([
    ['brand', ['title']],
    ['results', added],
    ['close', ['thesis']],
  ]);
  const { slide } = (await callTool(client, 'deck_get_slide', { slideId: 'thesis' })) as {
    slide: unknown;
  };
  expect(slide).toEqual((kept as { slide: unknown }).slide);
  expect(await callTool(client, 'deck_validate', {})).toMatchObject({ ok: true });
});

test('imports slides with their images from another deck of the same user', async () => {
  const { url, server } = await fixture();
  const [alice, bob] = await Promise.all([connect(url, 'alice'), connect(url, 'bob')]);
  const { deckId: sourceDeckId } = await callTool<{ deckId: string }>(alice.client, 'deck_create', {
    name: 'Pilot results',
    from: 'blank',
  });
  const source = { targetDeck: sourceDeckId };
  await callTool(alice.client, 'deck_asset_add', {
    ...source,
    id: 'store',
    file: PIXEL,
    role: 'detail',
    alt: 'Store front',
    sourceUrl: 'https://example.com/store.png',
    license: 'Supplied',
    baseRevision: 0,
  });
  let info = await callTool<Outline>(alice.client, 'deck_get_info', source);
  const sectionId = info.sections[0]!.id;
  // The second id is taken in the target deck.
  for (const slide of [contentSlide('photo', 'store'), contentSlide('thesis')]) {
    await callTool(alice.client, 'deck_insert_slide', {
      ...source,
      sectionId,
      slide,
      baseRevision: info.revision,
    });
    info = await callTool<Outline>(alice.client, 'deck_get_info', source);
  }

  // The target has another image under the same id, which its own slides must keep.
  const start = await callTool<Outline>(alice.client, 'deck_get_info', {});
  await callTool(alice.client, 'deck_asset_add', {
    id: 'store',
    file: OTHER_PIXEL,
    role: 'detail',
    alt: 'Another store',
    sourceUrl: 'https://example.com/other.png',
    license: 'Supplied',
    baseRevision: start.revision,
  });
  const target = await callTool<Outline>(alice.client, 'deck_get_info', {});
  const request = {
    sourceDeckId,
    slideIds: ['photo', 'thesis'],
    after: 'title',
    baseRevision: target.revision,
  };
  const imported = await callTool(alice.client, 'deck_import_slides', request);
  expect(imported).toMatchObject({
    assets: ['store-2'],
    renamed: [{ from: 'thesis', to: 'thesis-2' }],
    revision: target.revision + 1,
  });
  const merged = await callTool<Outline>(alice.client, 'deck_get_info', {});
  expect(merged.sections[0]!.slides.map(({ id }) => id)).toEqual([
    'title',
    'photo',
    'thesis-2',
    'thesis',
  ]);
  expect(await callTool(alice.client, 'deck_validate', {})).toMatchObject({ ok: true });
  const headers = { [VIEWER_USER_HEADER]: 'alice' };
  const response = await fetch(new URL(`.${VIEWER_PATHS.document}?deck=first`, server.baseUrl), {
    headers,
  });
  const { deck } = (await response.json()) as {
    deck: { assets: Record<string, { twins: Record<string, string> }> };
  };
  const [kept] = Object.values(deck.assets.store!.twins);
  const [file] = Object.values(deck.assets['store-2']!.twins);
  expect(file).not.toBe(kept);
  expect(
    JSON.stringify(await callTool(alice.client, 'deck_get_slide', { slideId: 'photo' })),
  ).toContain('"asset":"store-2"');
  const image = await fetch(new URL(`.${VIEWER_PATHS.assets}alice/first/${file}`, server.baseUrl), {
    headers,
  });
  expect(image.status).toBe(200);
  expect((await image.arrayBuffer()).byteLength).toBeGreaterThan(0);
  expect(await callTool(alice.client, 'deck_get_info', source)).toEqual(info);

  const foreign = await bob.client.callTool({ name: 'deck_import_slides', arguments: request });
  expect(foreign.isError).toBe(true);
  const own = await alice.client.callTool({
    name: 'deck_import_slides',
    arguments: { ...request, sourceDeckId: 'first', baseRevision: merged.revision },
  });
  expect(own.isError).toBe(true);
});
