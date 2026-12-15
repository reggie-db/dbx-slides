import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { DeckDocument } from '@turboslide/schema/deck';
import { workedDocument } from '@turboslide/schema/fixtures';
import { memoryBlobClient } from '@turboslide/store/blob-fake';
import type { DeckStore } from '@turboslide/store/store';
import type { buildPptx } from '../pptx/build.ts';
import { loadFontsCatalog } from '../pptx/fonts-map.ts';
import type { ExtractOptions, ExtractResult } from '../scene/extract.ts';
import { batchInputOf, createBatchExports } from './jobs.ts';
import { JOB_MAX_AGE_MS } from './plan.ts';

let PNG: Buffer;
const roots: string[] = [];

beforeAll(async () => {
  PNG = await sharp({ create: { width: 32, height: 18, channels: 3, background: '#ffffff' } })
    .png()
    .toBuffer();
});

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'turboslide-batch-jobs-'));
  roots.push(root);
  const original = workedDocument();
  let current: DeckDocument = {
    deck: {
      ...original.deck,
      id: 'batch-deck',
      title: 'Batch deck',
      sections: [{ id: 'brand', name: 'Brand', slideIds: ['opener-brand', 'title', 'thesis'] }],
    },
    slides: {
      'opener-brand': original.slides['opener-brand']!,
      title: original.slides.title!,
      thesis: original.slides.thesis!,
    },
  };
  const history = new Map<number, DeckDocument>([
    [current.deck.revision, structuredClone(current)],
  ]);
  mkdirSync(join(root, 'assets'), { recursive: true });
  writeFileSync(join(root, 'assets/liquid-metal-diamond-light.png'), PNG);
  writeFileSync(join(root, 'assets/liquid-metal-diamond-dark.png'), PNG);
  const store = {
    id: 'batch-deck',
    read: async () => ({ document: current, issues: [], ok: true }),
    documentAtRevision: async (revision: number) => {
      const saved = history.get(revision);
      if (saved === undefined) throw new RangeError(`No revision ${revision}`);
      return saved;
    },
  } satisfies Pick<DeckStore, 'id' | 'read' | 'documentAtRevision'>;
  const extract = async (options: ExtractOptions): Promise<ExtractResult> => ({
    renderer: 'test-chromium',
    warnings: [],
    wordmark: {},
    scenes: (options.slideIds ?? []).flatMap((slideId) =>
      options.themes.map((theme) => {
        const n = options.numbering?.indexOf(slideId) ?? 0;
        const sheet = join(options.workDir, 'sheets', theme, `${slideId}@2x.png`);
        mkdirSync(join(options.workDir, 'sheets', theme), { recursive: true });
        writeFileSync(sheet, PNG);
        return {
          slideId,
          n: n + 1,
          total: options.numbering?.length ?? 1,
          theme,
          kind: 'content' as const,
          title: slideId,
          sheet: [0, 0, 1600, 900] as [number, number, number, number],
          paper: 'rgb(255, 255, 255)',
          ink: 'rgb(7, 7, 7)',
          frame: { rules: [], crosses: [], crossColor: 'rgb(0, 0, 0)' },
          plates: [],
          chips: [],
          texts: [],
          rules: [],
          rects: [],
          rasters: [],
          blocks: [],
          fonts: [],
          sheetImage: sheet,
          warnings: [],
          shaders: [],
        };
      }),
    ),
  });
  const build: typeof buildPptx = async (scenes) => ({
    bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
    slides: scenes.map((scene) => ({
      slideId: scene.slideId,
      title: scene.slideId,
      native: [],
      raster: [],
    })),
    families: [],
    embedded: [],
    geometry: [],
    geometryInBounds: true,
    groups: 0,
    perfect: true,
    validation: {
      valid: true,
      parts: 8,
      relationships: 8,
      invalidRelationships: [],
      undeclaredParts: [],
      missingOverrides: [],
      issues: [],
    },
    contentTypes: { removedOverrides: [], fixedTypes: [] },
    stripped: { kern: 0, extLst: 0, custGeom: 0 },
    tables: [],
    links: { written: 0, unresolved: [] },
    residual: [],
    warnings: [],
  });
  let clock = 1_700_000_000_000;
  const client = memoryBlobClient('https://fake.blob.local', {
    now: () => new Date(clock).toISOString(),
  });
  const exports = createBatchExports({
    store,
    directory: root,
    client,
    extract,
    build,
    fontsCatalog: loadFontsCatalog(),
    env: { TURBOSLIDE_EXPORT_BATCH: '2' },
    now: () => clock,
  });
  return {
    root,
    client,
    exports,
    advance: (ms: number) => {
      clock += ms;
    },
    dropRevision: (revision: number) => {
      history.delete(revision);
    },
    setCurrent: (next: DeckDocument) => {
      current = next;
    },
  };
}

describe('batchExport orchestration', () => {
  it('validates batch input and strips caller output or continuation fields', () => {
    expect(
      batchInputOf({ mode: 'native', out: '/tmp/ignore', batch: { jobId: 'a', index: 0, of: 1 } }),
    ).toEqual({
      format: 'pptx',
      mode: 'native',
    });
    expect(() => batchInputOf({ format: 'pdf' })).toThrow(/PPTX only/);
    expect(() => batchInputOf({ includeComments: true })).toThrow(/comments/);
    expect(() => batchInputOf(null)).toThrow(/JSON object/);
  });

  it('plans, retries batches, merges in order, and rejects incomplete or cancelled jobs', async () => {
    const f = fixture();
    const started = await f.exports.start({ theme: ['light'] });
    expect(started.batches).toEqual([['opener-brand', 'title'], ['thesis']]);
    await expect(f.exports.merge(started.jobId, join(f.root, 'incomplete'))).rejects.toThrow(
      /did not finish/,
    );
    expect(await f.exports.batch(started.jobId, 1, 2)).toMatchObject({ index: 1, slides: 1 });
    expect(await f.exports.batch(started.jobId, 0, 2)).toMatchObject({ index: 0, slides: 2 });
    expect(await f.exports.batch(started.jobId, 0, 2)).toMatchObject({ index: 0, slides: 2 });
    const merged = await f.exports.merge(started.jobId, join(f.root, 'out'));
    expect(merged.result.merged.slides.map((slide) => slide.slideId)).toEqual([
      'opener-brand',
      'title',
      'thesis',
    ]);
    expect(await f.exports.cancel(started.jobId)).toMatchObject({ jobId: started.jobId });
    await expect(f.exports.batch(started.jobId, 0, 2)).rejects.toThrow(/No export job/);
  });

  it('detects stale assets, missing revisions, and expired plans', async () => {
    const f = fixture();
    const started = await f.exports.start({ theme: ['light'] });
    writeFileSync(join(f.root, 'assets/liquid-metal-diamond-light.png'), 'changed');
    expect(await f.exports.batch(started.jobId, 0, 2)).toEqual({ stale: 'asset' });
    f.dropRevision(started.revision);
    expect(await f.exports.batch(started.jobId, 1, 2)).toEqual({ stale: 'revision' });
    f.advance(JOB_MAX_AGE_MS + 1000);
    await expect(f.exports.merge(started.jobId, join(f.root, 'expired'))).rejects.toThrow(
      /expired/,
    );
  });
});
