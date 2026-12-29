import { afterAll, beforeAll, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { BATCH_SIZE_VARIABLE, JOB_MAX_AGE_MS } from '@turboslide/export/batch/plan';
import { checkPptx } from '@turboslide/export/check';
import { buildRunOutputSchema } from '@turboslide/schema/actions';
import { exportBatchResultSchema, exportReportSchema } from '@turboslide/schema/export';
import { workedDocument } from '@turboslide/schema/fixtures';
import { startServer } from '../src/server.ts';
import { exportDownloadPath, VIEWER_PATHS, VIEWER_USER_HEADER } from '../src/shared.ts';

let root: string;
let server: Awaited<ReturnType<typeof startServer>>;
const previousBatchSize = process.env[BATCH_SIZE_VARIABLE];
const original = workedDocument();
const user = 'export-owner';
const basePath = '/embedded';

function request(path: string, input?: unknown, identity = user) {
  return fetch(new URL(`${basePath}${path}`, server.url), {
    ...(input === undefined ? {} : { method: 'POST', body: JSON.stringify(input) }),
    headers: {
      Origin: server.url.origin,
      'Content-Type': 'application/json',
      [VIEWER_USER_HEADER]: identity,
    },
  });
}

async function action(input: unknown, identity = user, deck = 'export-deck') {
  return request(`${VIEWER_PATHS.actions}export.run?deck=${deck}`, input, identity);
}

async function start(input: unknown = { format: 'pptx', mode: 'native', theme: ['light'] }) {
  const response = await request(`${VIEWER_PATHS.export}export-deck?start=1`, input);
  expect(response.status).toBe(200);
  return (await response.json()) as {
    jobId: string;
    revision: number;
    batches: string[][];
    total: number;
  };
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'dbx-slides-export-'));
  const directory = join(root, 'decks', 'export-deck');
  await mkdir(join(directory, 'slides'), { recursive: true });
  await writeFile(
    join(directory, 'deck.json'),
    JSON.stringify({
      ...original.deck,
      id: 'export-deck',
      title: 'Export test',
      assets: {},
      sections: [{ id: 'brand', name: 'Brand', slideIds: ['title', 'thesis'] }],
    }),
  );
  for (const id of ['title', 'thesis']) {
    await writeFile(join(directory, 'slides', `${id}.json`), JSON.stringify(original.slides[id]));
  }
  process.env[BATCH_SIZE_VARIABLE] = '1';
  server = await startServer({
    directory,
    port: 0,
    basePath,
    fileStorageDir: join(root, 'storage'),
  });
});

afterAll(async () => {
  server.stop(true);
  await server.closeStorage();
  await rm(root, { recursive: true, force: true });
  if (previousBatchSize === undefined) delete process.env[BATCH_SIZE_VARIABLE];
  else process.env[BATCH_SIZE_VARIABLE] = previousBatchSize;
});

test('export.run is implemented and rejects malformed or unsupported operations before rendering', async () => {
  const description = await request(`${VIEWER_PATHS.actions}export.run?deck=export-deck`);
  expect(await description.json()).toMatchObject({ implemented: true });
  for (const input of [
    { format: 'pptx', unknown: true },
    { format: 'pptx', includeComments: true },
    { format: 'pdf', includeNotes: true },
    { format: 'pptx', merge: { jobId: '../../outside' } },
    { format: 'pdf', batch: { jobId: 'missing', index: 0, of: 1 } },
    { format: 'pptx', batch: { jobId: 'missing', index: 0, of: 1 }, merge: { jobId: 'missing' } },
  ]) {
    expect((await action(input)).status).toBe(400);
  }
  expect((await action({ format: 'pptx' }, user, 'unknown')).status).toBe(404);
  expect(
    (await request(`${VIEWER_PATHS.export}export-deck?start=1`, { format: 'pdf' })).status,
  ).toBe(400);
  const crossOrigin = await fetch(
    new URL(`${basePath}${VIEWER_PATHS.export}export-deck?start=1`, server.url),
    {
      method: 'POST',
      headers: { Origin: 'https://other.invalid' },
      body: '{}',
    },
  );
  expect(crossOrigin.status).toBe(403);
  const invalid = await request(`${VIEWER_PATHS.export}export-deck?start=1`, { unknown: true });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({
    error: { code: 'unknown_field', pointer: '/unknown' },
  });
});

test('build.run writes a scoped standalone HTML download, not the requested server path', async () => {
  const route = `${VIEWER_PATHS.actions}build.run?deck=export-deck`;
  expect(await (await request(route)).json()).toMatchObject({ implemented: true });
  const requested = join(root, 'outside.html');
  const response = await request(route, { out: requested, includeNotes: true, quality: 92 });
  const raw: unknown = await response.json();
  expect(response.status, JSON.stringify(raw)).toBe(200);
  const built = buildRunOutputSchema.parse(raw);
  expect(built.path).not.toBe(requested);
  expect(built.assertions.every((assertion) => assertion.passed)).toBe(true);
  const path = exportDownloadPath('export-deck', built.path);
  expect((await request(path, undefined, 'another-user')).status).toBe(404);
  const download = await request(path);
  expect(download.status).toBe(200);
  expect(download.headers.get('content-type')).toContain('text/html');
  expect(download.headers.get('content-security-policy')).toBe('sandbox');
  const html = await download.text();
  expect(html).toContain('<!doctype html>');
  expect(html).toContain('id="ts-notes"');
  expect(html).toContain('data-slide="title"');
  expect(html).toContain('data:font/');
});

test('batch jobs are scoped, reject incomplete merges, and cancel without reviving parts', async () => {
  const plan = await start();
  expect(plan.total).toBe(2);
  expect(plan.batches).toEqual([['title'], ['thesis']]);
  const batch = { format: 'pptx', batch: { jobId: plan.jobId, index: 0, of: 2 } };
  expect((await action(batch, 'another-user')).status).toBe(404);
  expect((await action({ ...batch, batch: { ...batch.batch, of: 1 } })).status).toBe(400);
  expect((await action({ format: 'pptx', merge: { jobId: plan.jobId } })).status).toBe(404);
  const cancel = await request(`${VIEWER_PATHS.export}export-deck?cancel=${plan.jobId}`, {});
  expect(cancel.status).toBe(200);
  expect((await cancel.json()).removed).toBeGreaterThan(0);
  expect((await action(batch)).status).toBe(404);
  expect((await action({ format: 'pptx', merge: { jobId: plan.jobId } })).status).toBe(404);
});

test('exports both themes and keeps each scoped file downloadable until expiry', async () => {
  const response = await action({ format: 'pptx', mode: 'native', slideIds: ['title'] });
  const raw: unknown = await response.json();
  expect(response.status, JSON.stringify(raw)).toBe(200);
  const report = exportReportSchema.parse(raw);
  expect(report.revision).toBe(original.deck.revision);
  expect(report.files).toHaveLength(3);
  expect(report.slides.map((slide) => slide.slideId)).toEqual(['title', 'title']);
  for (const entry of report.files) {
    const path = exportDownloadPath(report.deckId, entry.path);
    expect((await request(path, undefined, 'another-user')).status).toBe(404);
    for (let attempt = 0; attempt < 2; attempt++) {
      const download = await request(path);
      expect(download.status).toBe(200);
      const bytes = new Uint8Array(await download.arrayBuffer());
      expect(bytes.byteLength).toBe(entry.bytes);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry.sha256);
    }
  }
  const pptx = report.files.find((entry) => entry.path.endsWith('.pptx'))!;
  const checked = await checkPptx(pptx.path, { quickLook: false });
  expect(checked.valid).toBe(true);
  expect(checked.slides).toBe(1);
  expect(checked.titledSlides).toBe(1);
  const expired = new Date(Date.now() - JOB_MAX_AGE_MS - 1000);
  await utimes(dirname(pptx.path), expired, expired);
  expect((await request(exportDownloadPath(report.deckId, pptx.path))).status).toBe(404);
});

test('renders batches, retries one batch, merges in order, and deletes downloads on cancellation', async () => {
  const plan = await start({
    format: 'pptx',
    mode: 'native',
    theme: ['light'],
    includeNotes: true,
  });
  for (const index of [1, 0, 0]) {
    const response = await action({ format: 'pptx', batch: { jobId: plan.jobId, index, of: 2 } });
    const result = await response.json();
    expect(response.status, JSON.stringify(result)).toBe(200);
    expect(exportBatchResultSchema.parse(result)).toMatchObject({ index, slides: 1 });
  }
  const merged = await action({ format: 'pptx', merge: { jobId: plan.jobId } });
  const raw = await merged.json();
  expect(merged.status, JSON.stringify(raw)).toBe(200);
  const report = exportReportSchema.parse(raw);
  expect(report.revision).toBe(plan.revision);
  expect(report.slides.map((slide) => slide.slideId)).toEqual(['title', 'thesis']);
  const file = report.files[0]!;
  const checked = await checkPptx(file.path, { quickLook: false });
  expect(checked.valid).toBe(true);
  expect(checked.slides).toBe(2);
  const path = exportDownloadPath(report.deckId, file.path);
  expect((await request(path)).status).toBe(200);
  expect((await request(`${VIEWER_PATHS.export}export-deck?cancel=${plan.jobId}`, {})).status).toBe(
    200,
  );
  expect((await request(path)).status).toBe(404);
});
