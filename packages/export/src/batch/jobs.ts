// The batched Perfect export, part three: the job lifecycle over a DeckStore and a BlobClient
// (gslides-parity SPEC-2 8.1, 0.31, 0.44, 0.45, 0.48). Plans the export from the store's current
// revision, renders one batch at the plan's revision with the play list's numbering inside the
// process browser slot, streams stored parts to a staging folder to merge the PPTX per theme
// without a browser, and cancels or prunes jobs under `exports/<deckId>/`. Framework free: the
// studio and the embedded server wrap this owner with their route, link and worker adapters.
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';

import { exportRunInputSchema } from '@turboslide/schema/actions';
import type { DeckDocument } from '@turboslide/schema/deck';
import { NATIVE_BLOCK_TYPES } from '@turboslide/schema/export';
import type { ExportBatchResult } from '@turboslide/schema/export';
import { SLUG_PATTERN } from '@turboslide/schema/ids';
import type { Theme } from '@turboslide/schema/render';
import { blobContentType } from '@turboslide/store/blob-store';
import type { BlobClient } from '@turboslide/store/blob-store';
import { isSafeKey } from '@turboslide/store/seed';
import type { DeckStore } from '@turboslide/store/store';

import { extractScenes } from '../scene/extract.ts';
import type { buildPptx } from '../pptx/build.ts';
import type { FontsCatalog } from '../pptx/fonts-map.ts';
import {
  batchRecordName,
  mergeParts,
  relocateScene,
  scenePartName,
  wordmarkPartName,
} from './merge.ts';
import type { BatchRecord, MergeResult } from './merge.ts';
import {
  JOB_MAX_AGE_MS,
  assetHashes,
  batchSize,
  deckExportsPrefix,
  isJobId,
  isStale,
  jobIdNow,
  jobPrefix,
  partsPrefix,
  planBatches,
  planKey,
  planPlayList,
  staleJobPaths,
} from './plan.ts';
import type { BatchExportInput, ExportPlan } from './plan.ts';

export { isJobId };
export type { ExportBatchResult };

export type BatchExportsDeps = {
  store: Pick<DeckStore, 'id' | 'read' | 'documentAtRevision'>;
  directory: string;
  client: BlobClient;
  ensureAssets?: () => Promise<void>;
  extract?: typeof extractScenes;
  build?: typeof buildPptx;
  fontsCatalog?: FontsCatalog;
  env?: Readonly<Record<string, string | undefined>>;
  now?: () => number;
};

export type StartBatchExportResult = {
  jobId: string;
  revision: number;
  batches: string[][];
  /** the batch size in force (TURBOSLIDE_EXPORT_BATCH or 60) */
  batchSize: number;
  /** the slides the file will hold */
  total: number;
};

export type MergeBatchExportResult = {
  plan: ExportPlan;
  result: MergeResult;
  log: string[];
};

export type BatchExports = {
  readPlan: (jobId: string) => Promise<ExportPlan | null>;
  start: (rawInput: unknown) => Promise<StartBatchExportResult>;
  batch: (jobId: string, index: number, of?: number) => Promise<ExportBatchResult>;
  merge: (jobId: string, outDir: string) => Promise<MergeBatchExportResult>;
  cancel: (jobId: string) => Promise<{ jobId: string; removed: number }>;
};

/** The export.run input for a batched job: PPTX, validated by the action's schema, `out`, `batch` and `merge` removed. */
export function batchInputOf(raw: unknown): BatchExportInput {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('An export input must be one JSON object');
  }
  const parsed = exportRunInputSchema.safeParse({ format: 'pptx', ...raw });
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new TypeError(
      `export.run: invalid input at /${first?.path.map(String).join('/') ?? ''}: ${first?.message ?? 'invalid'}`,
    );
  }
  const { out: _out, batch: _batch, merge: _merge, ...input } = parsed.data;
  if (input.format !== 'pptx') {
    throw new TypeError(
      'A batched export is PPTX only: the PDF is one print of the whole document and stays a single call (SPEC-2 8.1)',
    );
  }
  if (input.includeComments === true) {
    throw new TypeError('Batched exports do not support comments');
  }
  return { ...input, format: 'pptx' };
}

function requireDeckId(deckId: string): string {
  if (!SLUG_PATTERN.test(deckId)) throw new TypeError('deckId must be a slug');
  return deckId;
}

function readAssetFrom(dir: string): (relative: string) => Promise<Uint8Array | null> {
  const base = resolve(dir);
  return async (relative) => {
    if (!isSafeKey(relative)) return null;
    const file = resolve(join(base, ...relative.split('/')));
    if (!file.startsWith(base + sep) || !existsSync(file)) return null;
    return new Uint8Array(await readFile(file));
  };
}

async function readPlanFrom(
  client: BlobClient,
  deckId: string,
  jobId: string,
): Promise<ExportPlan | null> {
  const fetched = await client.get(planKey(deckId, jobId));
  if (fetched === null) return null;
  return JSON.parse(new TextDecoder().decode(fetched.bytes)) as ExportPlan;
}

/** Every job under the deck's export prefix older than 24 h goes (SPEC-2 0.45). */
async function pruneOldJobs(client: BlobClient, deckId: string, now: number): Promise<number> {
  const entries = await client.list(deckExportsPrefix(deckId));
  const doomed = staleJobPaths(entries, deckId, { now });
  if (doomed.length > 0) await client.del(doomed);
  return doomed.length;
}

/* one browser per process: batch calls on one instance run in turn (the render worker's rule) */
let slot: Promise<unknown> = Promise.resolve();
export function withBrowserSlot<T>(run: () => Promise<T>): Promise<T> {
  const next = slot.then(run, run);
  slot = next.catch(() => undefined);
  return next;
}

export function createBatchExports(deps: BatchExportsDeps): BatchExports {
  const deckId = requireDeckId(deps.store.id);
  const { store, directory, client } = deps;
  const ensureAssets = deps.ensureAssets ?? (async () => undefined);
  const extract = deps.extract ?? extractScenes;
  const now = deps.now ?? (() => Date.now());

  const ensureJobActive = async (jobId: string): Promise<ExportPlan> => {
    const plan = await readPlanFrom(client, deckId, jobId);
    if (plan === null || plan.deckId !== deckId || plan.jobId !== jobId) {
      throw new RangeError(`No export job ${jobId} for ${deckId}`);
    }
    const startedAt = Date.parse(plan.startedAt);
    if (!Number.isFinite(startedAt) || now() - startedAt > JOB_MAX_AGE_MS) {
      await pruneOldJobs(client, deckId, now());
      throw new RangeError(`Export job ${jobId} has expired`);
    }
    return plan;
  };

  return {
    async readPlan(jobId: string): Promise<ExportPlan | null> {
      if (!isJobId(jobId)) return null;
      try {
        return await ensureJobActive(jobId);
      } catch (error) {
        if (error instanceof RangeError) return null;
        throw error;
      }
    },

    async start(rawInput: unknown): Promise<StartBatchExportResult> {
      const input = batchInputOf(rawInput);
      const { document } = await store.read();
      if (document.deck.id !== deckId) {
        throw new RangeError(`Deck manifest id ${document.deck.id} does not match store ${deckId}`);
      }
      await ensureAssets();
      const { play, ids, omitted } = planPlayList(document, input);
      if (ids.length === 0) {
        throw new RangeError('every selected slide is skipped; nothing to export');
      }
      const size = batchSize(deps.env);
      const batches = planBatches(ids, size);
      const assets = await assetHashes(document, ids, readAssetFrom(directory));
      const tick = now();
      const jobId = jobIdNow(tick);
      const plan: ExportPlan = {
        version: 1,
        jobId,
        deckId,
        deckTitle: document.deck.title,
        revision: document.deck.revision,
        startedAt: new Date(tick).toISOString(),
        input,
        mode: input.mode ?? 'flatten',
        themes: input.theme ?? ['light', 'dark'],
        play,
        ids,
        omitted,
        batches,
        assets,
        ...(document.deck.defaults?.notes !== undefined
          ? { defaultNotes: document.deck.defaults.notes }
          : {}),
        ...(document.deck.brand?.typefaces === undefined
          ? {}
          : { typefaces: document.deck.brand.typefaces }),
      };
      await pruneOldJobs(client, deckId, tick);
      await client.put(planKey(deckId, jobId), new TextEncoder().encode(JSON.stringify(plan)), {
        overwrite: false,
        contentType: 'application/json',
      });
      return {
        jobId,
        revision: plan.revision,
        batches,
        batchSize: size,
        total: ids.length,
      };
    },

    async batch(jobId: string, index: number, of?: number): Promise<ExportBatchResult> {
      if (!isJobId(jobId)) throw new TypeError('jobId must be a job id');
      const plan = await ensureJobActive(jobId);
      if (of !== undefined && of !== plan.batches.length) {
        throw new TypeError(`the job has ${plan.batches.length} batch(es), not ${of}`);
      }
      const batchIds = plan.batches[index];
      if (!Number.isInteger(index) || batchIds === undefined) {
        throw new RangeError(`batch ${index} is not in the job (${plan.batches.length} batches)`);
      }
      let document: DeckDocument;
      try {
        document = await store.documentAtRevision(plan.revision);
      } catch (error) {
        if (error instanceof RangeError) return { stale: 'revision' };
        throw error;
      }
      await ensureAssets();
      const hashes = await assetHashes(document, batchIds, readAssetFrom(directory));
      const stale = isStale(plan, document, hashes);
      if (stale !== null) return { stale };
      const t = performance.now();
      const prefix = partsPrefix(deckId, jobId);
      const nativeTypes =
        plan.input.headings === 'raster'
          ? NATIVE_BLOCK_TYPES.filter((type) => type !== 'heading')
          : [...NATIVE_BLOCK_TYPES];
      return withBrowserSlot(async () => {
        await ensureJobActive(jobId);
        const work = await mkdtemp(join(tmpdir(), 'turboslide-batch-'));
        try {
          const extracted = await extract({
            deckDir: directory,
            document,
            themes: plan.themes,
            mode: plan.mode,
            slideIds: batchIds,
            numbering: plan.play,
            workDir: work,
            excludeShareAlike: plan.input.excludeShareAlike,
            nativeTypes,
            rasterScale: plan.input.rasterScale ?? 'auto',
            pictureScale: plan.input.pictureScale ?? 2,
          });
          await ensureJobActive(jobId);
          const written = new Set<string>();
          const put = async (name: string, bytes: Uint8Array): Promise<void> => {
            if (!isSafeKey(name)) throw new TypeError(`Unsafe batch part name ${name}`);
            const pathname = `${prefix}${name}`;
            written.add(pathname);
            await client.put(pathname, bytes, {
              overwrite: true,
              contentType: blobContentType(name),
            });
          };
          const uploaded = new Set<string>();
          for (const scene of extracted.scenes) {
            const { scene: part, uploads } = relocateScene(scene);
            for (const upload of uploads) {
              if (uploaded.has(upload.to)) continue;
              uploaded.add(upload.to);
              await put(upload.to, new Uint8Array(await readFile(upload.from)));
            }
            await put(scenePartName(part), new TextEncoder().encode(JSON.stringify(part)));
          }
          const wordmark: Theme[] = [];
          for (const theme of plan.themes) {
            const path = extracted.wordmark[theme];
            if (path === undefined || !existsSync(path)) continue;
            await put(wordmarkPartName(theme), new Uint8Array(await readFile(path)));
            wordmark.push(theme);
          }
          if ((await readPlanFrom(client, deckId, jobId)) === null) {
            if (written.size > 0) await client.del([...written]);
            throw new RangeError(`No export job ${jobId} for ${deckId}`);
          }
          const ms = Math.round(performance.now() - t);
          const record: BatchRecord = {
            index,
            slides: batchIds,
            ms,
            renderer: extracted.renderer,
            warnings: extracted.warnings,
            wordmark,
          };
          await put(batchRecordName(index), new TextEncoder().encode(JSON.stringify(record)));
          if ((await readPlanFrom(client, deckId, jobId)) === null) {
            if (written.size > 0) await client.del([...written]);
            throw new RangeError(`No export job ${jobId} for ${deckId}`);
          }
          return { index, slides: batchIds.length, ms, renderer: extracted.renderer };
        } finally {
          await rm(work, { recursive: true, force: true });
        }
      });
    },

    async merge(jobId: string, outDir: string): Promise<MergeBatchExportResult> {
      if (!isJobId(jobId)) throw new TypeError('jobId must be a job id');
      const plan = await ensureJobActive(jobId);
      const prefix = partsPrefix(deckId, jobId);
      const staging = await mkdtemp(join(tmpdir(), `turboslide-parts-${jobId}-`));
      const partsBase = resolve(staging);
      const log: string[] = [];
      try {
        const entries = await client.list(prefix);
        const scenes: string[] = [];
        const records: BatchRecord[] = [];
        for (const entry of entries) {
          if (!entry.pathname.startsWith(prefix)) continue;
          const name = entry.pathname.slice(prefix.length);
          if (!isSafeKey(name)) {
            throw new TypeError(`Unsafe part pathname ${entry.pathname}`);
          }
          const fetched = await client.get(entry.pathname);
          if (fetched === null) continue;
          const file = resolve(join(partsBase, ...name.split('/')));
          if (!file.startsWith(partsBase + sep)) {
            throw new TypeError(`Part ${name} escapes staging directory`);
          }
          await mkdir(dirname(file), { recursive: true });
          await writeFile(file, fetched.bytes);
          if (name.endsWith('.scene.json') && !name.includes('/')) scenes.push(file);
          if (/^batch-\d+\.json$/.test(name)) {
            records.push(JSON.parse(new TextDecoder().decode(fetched.bytes)) as BatchRecord);
          }
        }
        await ensureJobActive(jobId);
        log.push(
          `merge: ${entries.length} part(s) streamed, ${scenes.length} scene(s), ${records.length} batch record(s)`,
        );
        for (const record of records.sort((a, b) => a.index - b.index)) {
          log.push(`batch ${record.index}: ${record.slides.length} slide(s) in ${record.ms} ms`);
        }
        if (plan.typefaces !== undefined) await deps.ensureAssets?.();
        const result = await mergeParts({ partsDir: partsBase, scenes, records }, plan, {
          outDir,
          deckDir: deps.directory,
          ...(deps.build === undefined ? {} : { build: deps.build }),
          ...(deps.fontsCatalog === undefined ? {} : { fontsCatalog: deps.fontsCatalog }),
        });
        await ensureJobActive(jobId);
        log.push(`merge: built in ${result.ms} ms, peak ${result.peakMb} MiB`);
        return { plan, result, log };
      } finally {
        await rm(staging, { recursive: true, force: true });
      }
    },

    async cancel(jobId: string): Promise<{ jobId: string; removed: number }> {
      if (!isJobId(jobId)) throw new TypeError('jobId must be a job id');
      const entries = await client.list(jobPrefix(deckId, jobId));
      if (entries.length > 0) await client.del(entries.map((entry) => entry.pathname));
      return { jobId, removed: entries.length };
    },
  };
}
