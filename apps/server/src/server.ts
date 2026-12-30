// Loopback presentation server over the native renderer, editor and action dispatcher (SPEC 5.2, 5.3, 7.1).
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createDispatcher, InvalidInputError } from '@turboslide/agent/dispatch';
import { bindRequestAuthor } from '@turboslide/agent/http/auth';
import {
  handleActionRequest,
  isLocalRequest,
  readJsonBody,
  WRITE_BODY_LIMIT,
} from '@turboslide/agent/http/dispatch';
import { errorResponse, refuse } from '@turboslide/agent/http/errors';
import { outlineOf, registerReadActions } from '@turboslide/agent/http/readers';
import { inlineAssets } from '@turboslide/cli/assets';
import { kitTypefaceFiles } from '@turboslide/schema/brand';
import { registerBrandActions } from '@turboslide/cli/brand-actions';
import { headlessCanvasMeasurer } from '@turboslide/cli/deps/canvas';
import { registerAssetActions } from '@turboslide/materials/actions';
import { buildRunAnswer, buildStandaloneFile } from '@turboslide/cli/commands/build';
import { registerDeckActions } from '@turboslide/cli/deck-actions';
import type { DeckCopyInput, DeckIdInput, DeckListInput } from '@turboslide/cli/deck-actions';
import { derivedDir, loadDeck } from '@turboslide/cli/deck-files';
import { lintLists } from '@turboslide/cli/deps/theme';
import {
  latestRenderArtifact,
  latestSheetArtifact,
  registerRenderActions,
} from '@turboslide/cli/render-actions';
import type { RenderActionEnv } from '@turboslide/cli/render-actions';
import {
  assetFiles,
  registerStoreActions,
  slideImport,
  type SlideImportInput,
} from '@turboslide/cli/store-actions';
import { assetRelative } from '@turboslide/store/store';
import { createBatchExports, withBrowserSlot } from '@turboslide/export/batch/jobs';
import { isJobId, JOB_MAX_AGE_MS } from '@turboslide/export/batch/plan';
import { exportPptx } from '@turboslide/export/export-pptx';
import { exportPdf } from '@turboslide/export/pdf/build';
import { createMcpHttpHandler, SESSION_HEADER } from '@turboslide/mcp/http';
import type { McpHttpHandler } from '@turboslide/mcp/http';
import { loadSkills } from '@turboslide/mcp/skills';
import type { ServerCliOptions } from '@dbx-tools/slides/options';
import { createMcpServer } from '@turboslide/mcp/server';
import type { DeckSource } from '@turboslide/mcp/resources';
import { BUNDLE_MAX_BYTES, BUNDLE_MEDIA_TYPE } from '@turboslide/store/bundle';
import { noteFreshDeck, pushDeckDir } from '@turboslide/store/blob-store';
import type { BlobClient } from '@turboslide/store/blob-store';
import { diskBlobClient } from '@turboslide/store/blob-disk';
import { postgresBlobClient } from '@turboslide/store/blob-postgres';
import type { PostgresConnectionEndpoint } from '@turboslide/store/postgres-connection';
import { scopedBlobClient } from '@turboslide/store/blob-scope';
import { openFileStore } from '@turboslide/store/file-store';
import { checkRevision, openHostedDecks } from '@turboslide/store/hosted';
import type { HostedDecks } from '@turboslide/store/hosted';
import { packDeckDir } from '@turboslide/store/pack';
import { directorySeed, TEMPLATES_KEY } from '@turboslide/store/seed';
import type { DeckStore } from '@turboslide/store/store';
import {
  copyDeck,
  createDeck,
  listDeckHeads,
  removeDeck,
  readDefaultTemplateId,
  restoreDeck,
  StaleRevisionError,
  trashDeck,
} from '@turboslide/store/templates';
import type { CopyDeckResult, CreateDeckInput } from '@turboslide/store/templates';
import { unpackBundle } from '@turboslide/store/unpack';
import { catalogFont } from '@turboslide/fonts/catalog';
import { fontFileUrl } from '@turboslide/fonts/catalog-node';
import { INTER_ITALIC, INTER_ITALIC_WOFF2 } from '@turboslide/fonts/inter';
import { FONTS_ROUTE, fontFilePath, parseStylesheetPath } from '@turboslide/fonts/names';
import { BLOCK_CSS } from '@turboslide/render/block-css';
import { fontsCss } from '@turboslide/render/fonts';
import { escapeText } from '@turboslide/render/html';
import { loadPurifierFor } from '@turboslide/render/sanitize/html';
import { renderStandalone, themeBootScript } from '@turboslide/render/standalone';
import { loadThemeBundle } from '@turboslide/render/theme-node';
import { ACTIONS, buildRunInputSchema, exportRunInputSchema } from '@turboslide/schema/actions';
import type { ActionId } from '@turboslide/schema/actions';
import { deckAppearance } from '@turboslide/schema/deck';
import { ConflictError } from '@turboslide/schema/errors';
import { FONT_IDS, isFontId } from '@turboslide/schema/fonts';
import { standaloneChromeHtml } from '@turboslide/viewer/standalone/chrome';
import {
  assetBase,
  normalizeBasePath,
  pagePath,
  serverPath,
  viewerIdentity,
  VIEWER_PATHS,
  VIEWER_USER_HEADER,
} from './shared.ts';
import type { ViewerIdentity } from './shared.ts';
import {
  browserBundles,
  editorBrandCss as readEditorBrandCss,
  viewerRuntime,
} from './browser-assets.ts';
import { renderHeaderContent } from './header-content.ts';

const runtime = viewerRuntime();
const bundle = loadThemeBundle();
const editorBrandCss = readEditorBrandCss();

// Only catalogued font files are reachable. Deck files and arbitrary filesystem paths are not.
const fonts = new Map(
  FONT_IDS.flatMap((id) =>
    catalogFont(id).files.map(
      (file) => [fontFilePath(id, file.file), fontFileUrl(id, file.file)] as const,
    ),
  ),
);
fonts.set(`/assets/${INTER_ITALIC.file}`, INTER_ITALIC_WOFF2);

export async function renderViewer(directory: string, basePath = '/'): Promise<string> {
  const loaded = loadDeck(directory);
  if (loaded.missing.length > 0) {
    throw new Error(`Missing slides: ${loaded.missing.join(', ')}`);
  }
  if (loaded.order.length === 0) throw new Error('The deck has no slides');
  await loadPurifierFor(loaded.deck, Object.values(loaded.slides));
  const assets = await inlineAssets(
    directory,
    loaded.deck.assets,
    undefined,
    kitTypefaceFiles(loaded.deck.brand),
  );
  if (assets.failed.length > 0) {
    throw new Error(assets.failed.map((asset) => `${asset.path}: ${asset.error}`).join('\n'));
  }
  const rendered = renderStandalone(loaded.deck, Object.values(loaded.slides), {
    bundle,
    assetUris: assets.uris,
    runtime,
    chromeHtml: standaloneChromeHtml(loaded.deck.title, { embedded: true }),
    fontSrc: (id, file) => serverPath(fontFilePath(id, file.file), basePath),
  });
  if (rendered.missing.length > 0) {
    throw new Error(`Cannot display deck: ${rendered.missing.join(', ')}`);
  }
  if (rendered.slides.length === 0) throw new Error('The deck has no visible slides');
  for (const warning of rendered.warnings) console.warn(`server: ${warning}`);
  return rendered.html;
}

function page(title: string, body: string, script: string, css: string, head = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeText(title)}</title>${head}<link rel="stylesheet" href="${css}"></head><body>${body}<script type="module" src="${script}"></script></body></html>`;
}

type AssetRoute = {
  user: string;
  deckId: string;
};

function assetRouteOf(pathname: string): AssetRoute | null {
  if (!pathname.startsWith(VIEWER_PATHS.assets)) return null;
  const assetPath = pathname.slice(VIEWER_PATHS.assets.length);
  const userEnd = assetPath.indexOf('/');
  const deckEnd = userEnd < 0 ? -1 : assetPath.indexOf('/', userEnd + 1);
  if (userEnd <= 0 || deckEnd <= userEnd + 1) {
    throw new TypeError('Invalid asset path');
  }
  try {
    return {
      user: decodeURIComponent(assetPath.slice(0, userEnd)),
      deckId: decodeURIComponent(assetPath.slice(userEnd + 1, deckEnd)),
    };
  } catch {
    throw new TypeError('Invalid asset path');
  }
}

export type ServerOptions = Omit<
  ServerCliOptions,
  | 'deck'
  | 'postgresConnectionEndpoint'
  | 'postgresConnectionBearerToken'
  | 'postgresConnectionBearerTokenFile'
> & {
  directory: string;
  stateDir?: string;
  postgresConnectionEndpoint?: PostgresConnectionEndpoint;
  /** A separate mirror per test or process. The default is under the server state directory. */
  overlayRoot?: string;
};

type ViewerDeck = { directory: string; title: string };
type ViewerBackend = {
  store: DeckStore;
  dispatcher: ReturnType<typeof createDispatcher>;
  renderEnv: RenderActionEnv;
  exports: ReturnType<typeof createBatchExports>;
};
type ViewerContext = {
  hosted: HostedDecks | null;
  blob: BlobClient | null;
  decksDir: string;
  decks: Map<string, ViewerDeck>;
  refreshDecks: () => Promise<void>;
  ensureDeck: (id: string) => Promise<{ directory: string; store: DeckStore }>;
  backend: (id: string) => Promise<ViewerBackend>;
};

function selectedDeckId(decks: ReadonlyMap<string, ViewerDeck>, seedDeckId: string): string | null {
  if (decks.has(seedDeckId)) return seedDeckId;
  return decks.keys().next().value ?? null;
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function exportRoot(stateDir: string, identity: ViewerIdentity, deckId: string): string {
  return join(stateDir, 'exports', digest(identity.principalId), deckId);
}

function pruneExportRoot(root: string, now: number = Date.now()): void {
  if (!existsSync(root)) return;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const job = join(root, entry.name);
    const stat = lstatSync(job, { throwIfNoEntry: false });
    if (stat !== undefined && now - stat.mtimeMs > JOB_MAX_AGE_MS) {
      rmSync(job, { recursive: true, force: true });
    }
  }
}

function registerExportAction(
  dispatcher: ReturnType<typeof createDispatcher>,
  options: {
    directory: string;
    root: string;
    store: DeckStore;
    exports: ReturnType<typeof createBatchExports>;
    ensureAssets: () => Promise<void>;
  },
): void {
  dispatcher.register('export.run', async (raw) => {
    const input = exportRunInputSchema.parse(raw);
    if (input.includeComments === true) {
      throw new TypeError('Comment export is not supported by the direct server');
    }
    pruneExportRoot(options.root);
    if (input.batch !== undefined && input.merge !== undefined) {
      throw new TypeError('Choose either batch or merge, not both');
    }
    if ((input.batch !== undefined || input.merge !== undefined) && input.format !== 'pptx') {
      throw new TypeError('Batched exports are PPTX only');
    }
    if (input.batch !== undefined) {
      return await options.exports.batch(input.batch.jobId, input.batch.index, input.batch.of);
    }
    if (input.merge !== undefined) {
      if (!isJobId(input.merge.jobId)) throw new TypeError('jobId must be a job id');
      const outDir = join(options.root, input.merge.jobId);
      try {
        const merged = await options.exports.merge(input.merge.jobId, outDir);
        return merged.result.merged;
      } catch (error) {
        rmSync(outDir, { recursive: true, force: true });
        throw error;
      }
    }
    return withBrowserSlot(async () => {
      await options.ensureAssets();
      const document = (await options.store.read()).document;
      const outDir = join(options.root, randomUUID());
      const slideIds =
        input.slideIds === undefined || input.slideIds === 'all' ? undefined : input.slideIds;
      if (input.format === 'pdf') {
        if (input.includeNotes === true) {
          throw new TypeError('PDF exports do not carry speaker notes');
        }
        const themes = input.theme ?? [deckAppearance(document.deck)];
        if (themes.length !== 1) {
          throw new TypeError('A PDF export takes one theme');
        }
        const result = await exportPdf({
          deckDir: options.directory,
          document,
          outDir,
          theme: themes[0],
          ...(slideIds === undefined ? {} : { slideIds }),
          ...(input.includeSkipped === true ? { includeSkipped: true } : {}),
          verify: input.verify === true,
        });
        return result.report;
      }
      const result = await exportPptx({
        deckDir: options.directory,
        document,
        outDir,
        ...(input.mode === undefined ? {} : { mode: input.mode }),
        themes: input.theme ?? ['light', 'dark'],
        ...(input.fonts === undefined ? {} : { fonts: input.fonts }),
        ...(input.embedFonts === true ? { embedFonts: true } : {}),
        ...(input.excludeShareAlike === true ? { excludeShareAlike: true } : {}),
        ...(input.baseline === undefined ? {} : { baseline: input.baseline }),
        ...(input.headings === undefined ? {} : { headings: input.headings }),
        ...(input.rasterScale === undefined ? {} : { rasterScale: input.rasterScale }),
        ...(input.pictureScale === undefined ? {} : { pictureScale: input.pictureScale }),
        ...(input.svgVector === false ? { svgVector: false } : {}),
        ...(slideIds === undefined ? {} : { slideIds }),
        ...(input.includeSkipped === true ? { includeSkipped: true } : {}),
        ...(input.includeNotes === true ? { includeNotes: true } : {}),
        ...(input.verify === true ? { verify: { deckDir: options.directory } } : {}),
      });
      return result.merged;
    });
  });
}

/** The HTTP actions this server has no handler for; the editor hides the menu rows that run them. */
export function unavailableActions(dispatcher: { has: (id: ActionId) => boolean }): ActionId[] {
  return (Object.keys(ACTIONS) as ActionId[]).filter(
    (id) => ACTIONS[id].transports.includes('http') && !dispatcher.has(id),
  );
}

function exportedFile(root: string, requested: string): { file: string; type: string } {
  if (!existsSync(root) || !existsSync(requested)) throw new RangeError('Unknown export file');
  const realRoot = realpathSync(root);
  const realFile = realpathSync(requested);
  const inside = relative(realRoot, realFile);
  if (
    inside === '' ||
    inside === '..' ||
    inside.startsWith(`..${sep}`) ||
    resolve(realRoot, inside) !== realFile
  ) {
    throw new RangeError('Unknown export file');
  }
  const parts = inside.split(sep);
  if (parts.length !== 2 || parts.some((part) => part === '')) {
    throw new RangeError('Unknown export file');
  }
  const extension = /\.([a-z0-9]+)$/i.exec(realFile)?.[1]?.toLowerCase();
  const type =
    extension === 'pptx'
      ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      : extension === 'pdf'
        ? 'application/pdf'
        : extension === 'zip'
          ? 'application/zip'
          : extension === 'html'
            ? 'text/html; charset=utf-8'
            : null;
  if (type === null) throw new RangeError('Unknown export file');
  return { file: realFile, type };
}

export async function startServer(options: ServerOptions) {
  const skills = loadSkills(options);
  await skills;
  const basePath = normalizeBasePath(options.basePath);
  const headerContent = await renderHeaderContent(options);
  const directory = realpathSync(options.directory);
  const stateDir = resolve(
    options.stateDir ??
      (options.fileStorageDir
        ? join(options.fileStorageDir, '.state')
        : derivedDir(directory, process.cwd())),
  );
  const seedDeckId = loadDeck(directory).deck.id;
  const sourceDecksDir = dirname(directory);
  // Preload only the selected deck. Templates remain available for new decks;
  // existing user-owned decks are neither filtered nor removed.
  const seed = directorySeed(sourceDecksDir, { only: [basename(directory), TEMPLATES_KEY] });
  if (
    options.postgresConnectionUri !== undefined &&
    options.postgresConnectionEndpoint !== undefined
  ) {
    throw new TypeError(
      'Choose either postgresConnectionUri or postgresConnectionEndpoint, not both',
    );
  }
  const postgresSource = options.postgresConnectionUri ?? options.postgresConnectionEndpoint;
  const postgres =
    postgresSource === undefined
      ? null
      : await postgresBlobClient(postgresSource, { schema: options.postgresSchema });
  const blob =
    postgres ??
    (options.fileStorageDir ? diskBlobClient(options.fileStorageDir, { hidden: true }) : null);
  const storageId = postgres === null ? null : digest(`${postgres.location}\0${sourceDecksDir}`);
  const overlayBase = resolve(
    options.overlayRoot ?? join(stateDir, 'viewer-postgres', storageId ?? 'files'),
  );
  const bundles = await browserBundles();
  const contexts = new Map<string, Promise<ViewerContext>>();

  const createContext = async (identity: ViewerIdentity): Promise<ViewerContext> => {
    const scoped = blob === null ? null : scopedBlobClient(blob, identity.principalId);
    const hosted =
      scoped === null
        ? null
        : openHostedDecks({
            selection: {
              kind: 'blob',
              reason: postgres
                ? 'the server PostgreSQL connection option'
                : 'the server file storage directory',
              persistent: true,
              blob: true,
            },
            workspaceDecksDir: null,
            overlayRoot: join(overlayBase, digest(identity.principalId)),
            seed,
            blob: scoped,
            log: (line) => console.log(`server: ${line}`),
          });
    if (hosted !== null) await hosted.ready();
    const decksDir = hosted?.decksDir ?? sourceDecksDir;
    const decks = new Map<string, ViewerDeck>();
    const backends = new Map<string, Promise<ViewerBackend>>();

    const refreshDecks = async (): Promise<void> => {
      const next = new Map<string, ViewerDeck>();
      if (hosted !== null) {
        for (const head of await hosted.list()) {
          next.set(head.id, { directory: join(decksDir, head.id), title: head.title });
        }
      } else {
        for (const entry of readdirSync(decksDir, { withFileTypes: true })) {
          const deckDirectory = join(decksDir, entry.name);
          if (!entry.isDirectory() || !existsSync(join(deckDirectory, 'deck.json'))) continue;
          const loaded = loadDeck(deckDirectory);
          if (next.has(loaded.deck.id)) throw new Error(`Duplicate deck id: ${loaded.deck.id}`);
          next.set(loaded.deck.id, {
            directory: realpathSync(deckDirectory),
            title: loaded.deck.title,
          });
        }
      }
      decks.clear();
      for (const [id, deck] of next) decks.set(id, deck);
    };

    const ensureDeck = async (id: string): Promise<{ directory: string; store: DeckStore }> => {
      const deck = decks.get(id);
      if (deck === undefined) throw new RangeError('Unknown presentation');
      if (hosted !== null) {
        const store = await hosted.open(id);
        await hosted.ensureAssets(id);
        return { directory: deck.directory, store };
      }
      return { directory: deck.directory, store: openFileStore({ dir: deck.directory }) };
    };

    const mapStale = (error: unknown): never => {
      if (error instanceof StaleRevisionError) {
        throw new ConflictError(error.message, { currentRevision: error.currentRevision });
      }
      throw error;
    };

    const backend = async (id: string): Promise<ViewerBackend> => {
      let cached = backends.get(id);
      if (cached === undefined) {
        cached = (async () => {
          const { store, directory: mirror } = await ensureDeck(id);
          const dispatcher = createDispatcher();
          const ensureAssets = async () => {
            if (hosted !== null) await ensureDeck(id);
          };
          const measure = headlessCanvasMeasurer(mirror, () => loadDeck(mirror).slides);
          const deps = {
            store,
            lint: lintLists(),
            measureCanvas: async (...args: Parameters<typeof measure>) => {
              await ensureAssets();
              return measure(...args);
            },
          };
          const root = exportRoot(stateDir, identity, id);
          const exports = createBatchExports({
            directory: mirror,
            store,
            client:
              scoped ??
              diskBlobClient(join(stateDir, 'export-batches', digest(identity.principalId))),
            ensureAssets,
          });
          registerReadActions(dispatcher, {
            load: async () => (await store.read()).document,
            lint: deps.lint,
          });
          registerStoreActions(dispatcher, deps);
          registerDeckActions(dispatcher, { ...deps, decksDir });
          dispatcher.register('slide.import', async (raw, actionContext) => {
            const input = raw as SlideImportInput;
            if (input.sourceDeckId === id) {
              throw new RangeError('Use slide duplication within one presentation.');
            }
            await refreshDecks();
            const source = await ensureDeck(input.sourceDeckId);
            const document = (await source.store.read()).document;
            await ensureAssets();
            return slideImport(deps, actionContext, input, {
              document,
              copyAsset: async (relative) => {
                const path = join(source.directory, assetRelative(relative));
                await store.putAsset(relative, readFileSync(path));
              },
            });
          });
          registerBrandActions(dispatcher, deps);
          // Capture accepts caller-selected hosts and asset.dither reads local source paths.
          // Only expose operations that write through the scoped store and hosted intake.
          registerAssetActions(
            {
              register(action, handler) {
                if (action === 'asset.add' || action === 'slide.setBackgroundPicture') {
                  dispatcher.register(action, handler);
                } else if (action === 'picture.materialize') {
                  dispatcher.register(action, async (input, ctx) => {
                    await ensureAssets();
                    return handler(input, ctx);
                  });
                }
              },
            },
            {
              store: { ...store, dir: mirror },
              allowPaths: false,
              hosted: true,
              addOnly: true,
              dispatch: dispatcher.dispatch,
            },
          );
          const renderEnv: RenderActionEnv = {
            dir: mirror,
            prepareHosted: ensureAssets,
            derived: join(stateDir, 'mcp-derived', digest(identity.principalId), digest(id)),
            cwd: process.cwd(),
            processEnv: process.env,
            author: { kind: 'agent', name: identity.user, runId: 'direct-server' },
            log: (line) => console.log(`server: ${line}`),
          };
          registerRenderActions(dispatcher, renderEnv);
          registerExportAction(dispatcher, {
            directory: mirror,
            root,
            store,
            exports,
            ensureAssets,
          });
          // The file lands in this caller's export root, never at the client's `out`, and is
          // fetched through the export file route like a PowerPoint file.
          dispatcher.register('build.run', async (raw) => {
            const input = buildRunInputSchema.parse(raw);
            pruneExportRoot(root);
            await ensureAssets();
            const document = (await store.read()).document;
            const built = await buildStandaloneFile(mirror, document, {
              out: join(root, randomUUID(), `${id}.html`),
              budgetMB: input.budgetMB ?? 16,
              quality: input.quality,
              includeSkipped: input.includeSkipped,
              includeNotes: input.includeNotes,
              runtime,
              chromeHtml: standaloneChromeHtml(document.deck.title),
            });
            return buildRunAnswer(built);
          });
          dispatcher.register('deck.create', async (input) => {
            const given = input as Omit<CreateDeckInput, 'from'> & {
              from?: CreateDeckInput['from'];
            };
            const create = { ...given, from: given.from ?? readDefaultTemplateId(decksDir) };
            const result =
              hosted === null ? createDeck(decksDir, create) : await hosted.create(create);
            await refreshDecks();
            return result;
          });
          dispatcher.register('deck.list', async (input) => {
            const includeTrashed = (input as DeckListInput).includeTrashed === true;
            const heads = await (hosted === null
              ? listDeckHeads(decksDir, includeTrashed ? { includeTrashed: true } : {})
              : hosted.list(includeTrashed ? { includeTrashed: true } : {}));
            // Keep the configured seed first for consumers without a selection.
            return heads.sort(
              (left, right) => Number(right.id === seedDeckId) - Number(left.id === seedDeckId),
            );
          });
          dispatcher.register('deck.copy', async (input) => {
            const { baseRevision, ...copy } = input as DeckCopyInput;
            if (!decks.has(copy.id)) throw new RangeError('Unknown presentation');
            try {
              let result: CopyDeckResult;
              if (hosted === null) {
                checkRevision(decksDir, copy.id, baseRevision);
                result = copyDeck(decksDir, copy);
              } else {
                result = await hosted.copy(copy, baseRevision);
              }
              await refreshDecks();
              return result;
            } catch (error) {
              return mapStale(error);
            }
          });
          dispatcher.register('deck.trash', async (input) => {
            const { id: deckId, baseRevision } = input as DeckIdInput;
            if (!decks.has(deckId)) throw new RangeError('Unknown presentation');
            try {
              const result =
                hosted === null
                  ? trashDeck(decksDir, deckId, { baseRevision })
                  : await hosted.trash(deckId, baseRevision);
              await refreshDecks();
              return result;
            } catch (error) {
              return mapStale(error);
            }
          });
          dispatcher.register('deck.restore', async (input) => {
            const { id: deckId, baseRevision } = input as DeckIdInput;
            try {
              const result =
                hosted === null
                  ? restoreDeck(decksDir, deckId, { baseRevision })
                  : await hosted.restore(deckId, baseRevision);
              await refreshDecks();
              return result;
            } catch (error) {
              return mapStale(error);
            }
          });
          dispatcher.register('deck.remove', async (input) => {
            const { id: deckId, baseRevision } = input as DeckIdInput & { confirm: true };
            try {
              const result =
                hosted === null
                  ? removeDeck(decksDir, deckId, { baseRevision })
                  : await hosted.remove(deckId, baseRevision);
              backends.delete(deckId);
              rmSync(exportRoot(stateDir, identity, deckId), { recursive: true, force: true });
              await refreshDecks();
              return result;
            } catch (error) {
              return mapStale(error);
            }
          });
          return { store, dispatcher, renderEnv, exports };
        })();
        backends.set(id, cached);
      }
      return cached;
    };

    await refreshDecks();
    if (!decks.has(seedDeckId)) throw new Error('The selected presentation is unavailable');
    return { hosted, blob: scoped, decksDir, decks, refreshDecks, ensureDeck, backend };
  };

  const contextFor = (identity: ViewerIdentity): Promise<ViewerContext> => {
    const key = identity.principalId;
    let context = contexts.get(key);
    if (context === undefined) {
      context = createContext(identity).catch((error) => {
        contexts.delete(key);
        throw error;
      });
      contexts.set(key, context);
    }
    return context;
  };

  // The native MCP transport owns sessions and tool discovery. The loopback
  // host binds each session to the same user namespace and deck as the editor.
  const mcp: McpHttpHandler = createMcpHttpHandler({
    authorize: async (request) => {
      const url = new URL(request.url);
      const origin = request.headers.get('origin');
      if (origin !== null && origin !== url.origin) {
        return new Response('Same-origin requests only', { status: 403 });
      }
      const sessionId = request.headers.get(SESSION_HEADER);
      if (sessionId === null) return undefined;
      const session = mcp.sessions().find((entry) => entry.id === sessionId);
      // This is a single loopback instance, not a load-balanced studio. Never
      // reconstruct an unknown session from caller-controlled identity fields.
      if (session === undefined) {
        return new Response('Unknown MCP session; initialize again', { status: 404 });
      }
      const identity = viewerIdentity(
        request.headers.get(VIEWER_USER_HEADER) ?? url.searchParams.get('user'),
      );
      if (session.facts.user !== identity.user) {
        return new Response('MCP session belongs to another user or deck', { status: 403 });
      }
      const context = await contextFor(identity);
      const deckId = url.searchParams.get('deck') ?? selectedDeckId(context.decks, seedDeckId);
      if (session.facts.deckId !== deckId) {
        return new Response('MCP session belongs to another user or deck', { status: 403 });
      }
      return undefined;
    },
    createServer: async (request, sessionId) => {
      const url = new URL(request.url);
      const identity = viewerIdentity(
        request.headers.get(VIEWER_USER_HEADER) ?? url.searchParams.get('user'),
      );
      const context = await contextFor(identity);
      await context.refreshDecks();
      const deckId = url.searchParams.get('deck') ?? selectedDeckId(context.decks, seedDeckId);
      if (!deckId || !context.decks.has(deckId)) throw new RangeError('Unknown presentation');
      const { store, dispatcher, renderEnv } = await context.backend(deckId);
      const deck = context.decks.get(deckId)!;
      const document = async () => (await store.read()).document;
      const source: DeckSource = {
        deckId,
        manifest: async () => (await document()).deck,
        slides: async () =>
          outlineOf(await document()).flatMap((section) =>
            section.slides.map(({ id, n, title }) => ({ id, n, title })),
          ),
        slide: async (id) => (await document()).slides[id],
        latestRender: async (slideId, theme) => latestRenderArtifact(renderEnv, slideId, theme),
        latestSheet: async (theme) => latestSheetArtifact(renderEnv, theme),
        subscribe: (onChange) =>
          store.watch((event) => {
            const uris = [`deck://${deckId}/manifest`];
            for (const file of event.files) {
              const match = /^slides\/([a-z0-9-]+)\.json$/.exec(file);
              if (match) uris.push(`deck://${deckId}/slides/${match[1]}`);
            }
            onChange(uris);
          }),
      };
      const created = createMcpServer({
        skills,
        dispatcher,
        resolveTarget: async (targetId) => {
          await context.refreshDecks();
          if (!context.decks.has(targetId)) throw new RangeError('Unknown presentation');
          const target = await context.backend(targetId);
          return { dispatcher: target.dispatcher, deckDir: context.decks.get(targetId)!.directory };
        },
        source,
        author: {
          kind: 'agent',
          name: identity.user,
          runId: sessionId,
          principalId: identity.principalId,
        },
        deckDir: deck.directory,
      });
      return {
        server: created.server,
        facts: {
          deckId,
          user: identity.user,
          tools: created.catalogTools.map((entry) => entry.name),
        },
      };
    },
  });

  let mcpReady: Promise<void> | undefined;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: options.port,
    async fetch(request, nativeServer) {
      const headers = {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': 'frame-ancestors *',
      };
      const url = new URL(request.url);
      if (basePath && url.pathname !== basePath && !url.pathname.startsWith(`${basePath}/`)) {
        return new Response('Not found', { status: 404, headers });
      }
      const path = basePath ? url.pathname.slice(basePath.length) || '/' : url.pathname;
      if (
        path === `${VIEWER_PATHS.actions}export.run` ||
        path.startsWith(VIEWER_PATHS.export) ||
        path === VIEWER_PATHS.mcp
      ) {
        nativeServer.timeout(request, 0);
      }
      if (!isLocalRequest(request, {})) {
        return new Response('Local access only', { status: 403, headers });
      }
      let assetRoute: AssetRoute | null;
      try {
        assetRoute = assetRouteOf(path);
      } catch {
        return new Response('Invalid asset path', { status: 400, headers });
      }
      let identity: ViewerIdentity;
      try {
        const headerUser = request.headers.get(VIEWER_USER_HEADER);
        identity = viewerIdentity(headerUser ?? assetRoute?.user ?? url.searchParams.get('user'));
        if (headerUser !== null && assetRoute !== null && assetRoute.user !== identity.user) {
          return new Response('Unknown presentation', { status: 404, headers });
        }
      } catch {
        return new Response('Invalid presentation user', {
          status: 400,
          headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }

      if (path === VIEWER_PATHS.health) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          return new Response('Method not allowed', {
            status: 405,
            headers: { ...headers, Allow: 'GET, HEAD' },
          });
        }
        try {
          // Check the listening MCP route once, including initialization and
          // tool discovery. Concurrent startup probes share the same work.
          mcpReady ??= (async () => {
            const transport = new StreamableHTTPClientTransport(
              new URL(serverPath(VIEWER_PATHS.mcp, basePath), server.url),
            );
            const client = new Client({ name: 'dbx-slides-readiness', version: '1' });
            try {
              await client.connect(transport);
              const { tools } = await client.listTools();
              if (tools.length === 0) throw new Error('MCP tool discovery returned no tools');
            } finally {
              await transport.terminateSession().catch(() => undefined);
              await client.close();
            }
          })().catch((error: unknown) => {
            mcpReady = undefined;
            throw error;
          });
          await mcpReady;
          return Response.json({ status: 'ok', mcp: true }, { headers });
        } catch {
          return Response.json({ status: 'unavailable', mcp: false }, { status: 503, headers });
        }
      }

      if (path === VIEWER_PATHS.mcp) {
        if (!['GET', 'POST', 'DELETE'].includes(request.method)) {
          return new Response('Method not allowed', {
            status: 405,
            headers: { ...headers, Allow: 'GET, POST, DELETE' },
          });
        }
        return mcp.handle(request);
      }

      if (path === VIEWER_PATHS.bundleUpload) {
        if (request.method !== 'POST') {
          return new Response('Method not allowed', {
            status: 405,
            headers: { ...headers, Allow: 'POST' },
          });
        }
        if (request.headers.get('origin') !== url.origin) {
          return new Response('Same-origin requests only', { status: 403, headers });
        }
        const declared = Number.parseInt(request.headers.get('content-length') ?? '0', 10);
        if (declared > BUNDLE_MAX_BYTES) {
          return refuse(413, 'payload_too_large', 'The bundle is larger than 200 MB');
        }
        try {
          const context = await contextFor(identity);
          const body = new Uint8Array(await request.arrayBuffer());
          if (body.byteLength > BUNDLE_MAX_BYTES) {
            return refuse(413, 'payload_too_large', 'The bundle is larger than 200 MB');
          }
          await context.refreshDecks();
          const result = await unpackBundle(body, {
            decksDir: context.decksDir,
            maxBytes: BUNDLE_MAX_BYTES,
            ...(context.hosted === null
              ? {}
              : {
                  exists: async (deckId: string) =>
                    (await context.hosted!.has(deckId)) ||
                    existsSync(join(context.decksDir, deckId, 'deck.json')),
                }),
          });
          try {
            if (context.blob !== null) {
              await pushDeckDir(context.blob, result.deckId, result.dir, {
                overwrite: false,
                log: (line) => console.log(`server: ${line}`),
              });
              await noteFreshDeck(context.blob, result.deckId, new Date().toISOString(), (line) =>
                console.log(`server: ${line}`),
              );
            }
          } catch (error) {
            rmSync(result.dir, { recursive: true, force: true });
            throw error;
          }
          await context.refreshDecks();
          return Response.json(
            { id: result.deckId },
            {
              status: 201,
              headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
            },
          );
        } catch (error) {
          return errorResponse(error);
        }
      }

      if (path === VIEWER_PATHS.exportFile) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          return new Response('Method not allowed', {
            status: 405,
            headers: { ...headers, Allow: 'GET, HEAD' },
          });
        }
        const deckId = url.searchParams.get('deck');
        const file = url.searchParams.get('file');
        if (deckId === null || file === null) {
          return new Response('Unknown export file', { status: 404, headers });
        }
        try {
          const context = await contextFor(identity);
          await context.refreshDecks();
          if (!context.decks.has(deckId)) throw new RangeError('Unknown presentation');
          const root = exportRoot(stateDir, identity, deckId);
          pruneExportRoot(root);
          const selected = exportedFile(root, file);
          const bytes =
            request.method === 'HEAD'
              ? null
              : new Uint8Array(await Bun.file(selected.file).arrayBuffer());
          return new Response(bytes, {
            headers: {
              ...headers,
              'Content-Type': selected.type,
              'Content-Disposition': `attachment; filename="${basename(selected.file)}"`,
              // A standalone deck is a download; it never runs as a page on this origin.
              ...(selected.type.startsWith('text/html')
                ? { 'Content-Security-Policy': 'sandbox', 'X-Content-Type-Options': 'nosniff' }
                : {}),
            },
          });
        } catch (error) {
          return errorResponse(error);
        }
      }

      if (path.startsWith(VIEWER_PATHS.export)) {
        if (request.method !== 'POST') {
          return new Response('Method not allowed', {
            status: 405,
            headers: { ...headers, Allow: 'POST' },
          });
        }
        if (request.headers.get('origin') !== url.origin) {
          return new Response('Same-origin requests only', { status: 403, headers });
        }
        try {
          const deckId = decodeURIComponent(path.slice(VIEWER_PATHS.export.length));
          const context = await contextFor(identity);
          await context.refreshDecks();
          if (!context.decks.has(deckId)) throw new RangeError('Unknown presentation');
          const backend = await context.backend(deckId);
          const cancel = url.searchParams.get('cancel');
          if (cancel !== null) {
            const result = await backend.exports.cancel(cancel);
            rmSync(join(exportRoot(stateDir, identity, deckId), cancel), {
              recursive: true,
              force: true,
            });
            return Response.json(result, { headers });
          }
          if (url.searchParams.get('start') !== '1') {
            throw new TypeError('Use start=1 or cancel=<jobId>');
          }
          const body = await readJsonBody(request, WRITE_BODY_LIMIT);
          if (!body.ok) return body.response;
          const parsed = exportRunInputSchema.safeParse({
            format: 'pptx',
            ...(body.value as object),
          });
          if (!parsed.success) throw new InvalidInputError('export.run', parsed.error.issues);
          const input = parsed.data;
          if (
            input.batch !== undefined ||
            input.merge !== undefined ||
            input.includeComments === true
          ) {
            throw new TypeError('Batch start does not accept batch, merge, or comments');
          }
          return Response.json(await backend.exports.start(input), { headers });
        } catch (error) {
          return errorResponse(error);
        }
      }

      const bundleDownload = /^\/api\/decks\/([^/]+)\/bundle$/.exec(path);
      if (bundleDownload !== null) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          return new Response('Method not allowed', {
            status: 405,
            headers: { ...headers, Allow: 'GET, HEAD' },
          });
        }
        let bundleId: string;
        try {
          bundleId = decodeURIComponent(bundleDownload[1] ?? '');
        } catch {
          return new Response('Invalid presentation', { status: 400, headers });
        }
        try {
          const context = await contextFor(identity);
          await context.refreshDecks();
          if (!context.decks.has(bundleId)) throw new RangeError('Unknown presentation');
          const selected = await context.ensureDeck(bundleId);
          const packed = packDeckDir(selected.directory);
          return new Response(request.method === 'HEAD' ? null : packed.zip, {
            headers: {
              ...headers,
              'Content-Type': BUNDLE_MEDIA_TYPE,
              'Content-Disposition': `attachment; filename="${packed.fileName}"`,
            },
          });
        } catch (error) {
          return errorResponse(error);
        }
      }

      const editRoute = /^\/edit\/([^/]+)$/.exec(path);
      if (editRoute !== null) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          return new Response('Method not allowed', {
            status: 405,
            headers: { ...headers, Allow: 'GET, HEAD' },
          });
        }
        let editId: string;
        try {
          editId = decodeURIComponent(editRoute[1] ?? '');
        } catch {
          return new Response('Invalid presentation', { status: 400, headers });
        }
        try {
          const context = await contextFor(identity);
          await context.refreshDecks();
          if (!context.decks.has(editId)) throw new RangeError('Unknown presentation');
        } catch {
          return new Response('Unknown presentation', { status: 404, headers });
        }
        return new Response(null, {
          status: 302,
          headers: {
            ...headers,
            Location: pagePath('editor', editId, 1, identity.user, { basePath }),
          },
        });
      }

      if (request.method === 'GET' || request.method === 'HEAD') {
        if (path === '/favicon.ico') return new Response(null, { status: 204, headers });
        const built = bundles.get(path);
        if (built !== undefined) {
          return new Response(request.method === 'HEAD' ? null : built, {
            headers: { ...headers, 'Content-Type': built.type },
          });
        }
        if (path === VIEWER_PATHS.themeCss) {
          const css = `${bundle.fontsCss}\n${bundle.sheetCss}\n${bundle.stageCss}\n${BLOCK_CSS}\n${editorBrandCss}`;
          return new Response(request.method === 'HEAD' ? null : css, {
            headers: { ...headers, 'Content-Type': 'text/css; charset=utf-8' },
          });
        }
        if (path.startsWith(`${FONTS_ROUTE}/faces/`)) {
          const parsed = parseStylesheetPath(path.slice(FONTS_ROUTE.length + 1));
          if (!parsed || !parsed.ids.every(isFontId)) {
            return new Response('Unknown fonts', { status: 404, headers });
          }
          const css = fontsCss(parsed.ids, (id, file) =>
            serverPath(fontFilePath(id, file.file), basePath),
          );
          return new Response(request.method === 'HEAD' ? null : css, {
            headers: { ...headers, 'Content-Type': 'text/css; charset=utf-8' },
          });
        }
        const font = fonts.get(path);
        const file = font === undefined ? undefined : Bun.file(font);
        if (file !== undefined && (await file.exists())) {
          return new Response(request.method === 'HEAD' ? null : file, {
            headers: { ...headers, 'Content-Type': 'font/woff2' },
          });
        }
      }

      const deckRoute =
        path === VIEWER_PATHS.viewer ||
        path === VIEWER_PATHS.editor ||
        path === VIEWER_PATHS.document ||
        path.startsWith(VIEWER_PATHS.actions) ||
        path.startsWith(VIEWER_PATHS.assets);
      if (!deckRoute) return new Response('Not found', { status: 404, headers });

      let context: ViewerContext;
      try {
        context = await contextFor(identity);
        await context.refreshDecks();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`server: ${message}`);
        return new Response(`Cannot display deck:\n${message}`, {
          status: 500,
          headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }

      const requestedDeck = url.searchParams.get('deck');
      const id =
        assetRoute?.deckId ?? requestedDeck ?? selectedDeckId(context.decks, seedDeckId) ?? '';
      if (id === '' || !context.decks.has(id)) {
        return new Response('Unknown presentation', { status: 404, headers });
      }

      if (
        (path === VIEWER_PATHS.viewer || path === VIEWER_PATHS.editor) &&
        requestedDeck === null
      ) {
        const mode = path === VIEWER_PATHS.editor ? 'editor' : 'viewer';
        const slide = Math.max(1, Number.parseInt(url.searchParams.get('slide') ?? '1', 10) || 1);
        return new Response(null, {
          status: 302,
          headers: {
            ...headers,
            Location: pagePath(mode, id, slide, identity.user, { basePath }),
          },
        });
      }

      const deck = context.decks.get(id)!;
      if (path.startsWith(VIEWER_PATHS.actions)) {
        if (request.method === 'POST' && request.headers.get('origin') !== url.origin) {
          return new Response('Same-origin requests only', { status: 403, headers });
        }
        try {
          bindRequestAuthor(request, {
            kind: 'human',
            name: identity.user,
            principalId: identity.principalId,
          });
          const selectedBackend = await context.backend(id);
          return await handleActionRequest(request, path.slice(VIEWER_PATHS.actions.length), {
            dispatcher: selectedBackend.dispatcher,
            defaultDeck: id,
            deckDir: () => deck.directory,
            // This loopback task has no hosted authentication or token in its browser.
            env: {},
          });
        } catch (error) {
          return errorResponse(error);
        }
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', {
          status: 405,
          headers: { ...headers, Allow: 'GET, HEAD' },
        });
      }

      try {
        if (path === VIEWER_PATHS.viewer || path === VIEWER_PATHS.editor) {
          await context.ensureDeck(id);
          let html: string;
          if (path === VIEWER_PATHS.viewer) {
            html = await renderViewer(deck.directory, basePath);
          } else {
            const current = loadDeck(deck.directory).deck;
            const { dispatcher } = await context.backend(id);
            html = page(
              current.title,
              `${bundle.sprite}<div id="root" data-user="${escapeText(identity.user)}" data-disable-file-actions="${options.disableFileActions === true}" data-unavailable-actions="${escapeText(unavailableActions(dispatcher).join(' '))}"></div>`,
              serverPath(VIEWER_PATHS.editorScript, basePath),
              serverPath(VIEWER_PATHS.editorCss, basePath),
              `<base href="${serverPath('/', basePath)}"><script>${themeBootScript(deckAppearance(current))}</script><link rel="stylesheet" href="${serverPath(VIEWER_PATHS.themeCss, basePath)}">`,
            );
          }
          const response = new Response(request.method === 'HEAD' ? null : html, {
            headers: {
              ...headers,
              'Content-Type': 'text/html; charset=utf-8',
            },
          });
          if (headerContent === '' || request.method === 'HEAD') return response;
          return new HTMLRewriter()
            .on('head', {
              element(head) {
                head.append(headerContent, { html: true });
              },
            })
            .transform(response);
        }
        if (path === VIEWER_PATHS.document) {
          return Response.json((await (await context.backend(id)).store.read()).document, {
            headers,
          });
        }
        if (path.startsWith(VIEWER_PATHS.assets)) {
          if (url.searchParams.has('deck') && url.searchParams.get('deck') !== id) {
            return new Response('Unknown presentation', { status: 404, headers });
          }
          await context.ensureDeck(id);
          const loaded = loadDeck(deck.directory);
          const prefix = decodeURIComponent(assetBase(id, identity.user));
          const allowed = new Map(
            [
              ...Object.values(loaded.deck.assets).flatMap((asset) => assetFiles(asset)),
              ...kitTypefaceFiles(loaded.deck.brand),
            ].map((assetFile) => [`${prefix}${assetFile}`, assetFile]),
          );
          let assetFile: string | undefined;
          try {
            assetFile = allowed.get(decodeURIComponent(path));
          } catch {
            return new Response('Invalid asset path', { status: 400, headers });
          }
          if (assetFile !== undefined) {
            const candidate = resolve(deck.directory, assetFile);
            if (!existsSync(candidate)) return new Response('Not found', { status: 404, headers });
            const target = realpathSync(candidate);
            // A hosted mirror may sit under a symlink, such as macOS's temporary folder.
            const within = relative(realpathSync(deck.directory), target);
            if (within !== '..' && !within.startsWith(`..${sep}`) && !within.startsWith(sep)) {
              return new Response(request.method === 'HEAD' ? null : Bun.file(target), { headers });
            }
          }
          return new Response('Not found', { status: 404, headers });
        }
        return new Response('Not found', { status: 404, headers });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`server: ${message}`);
        return new Response(`Cannot display deck:\n${message}`, {
          status: 500,
          headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    },
  });

  const stop = server.stop.bind(server);
  return Object.assign(server, {
    baseUrl: new URL(serverPath('/', basePath), server.url),
    storage: postgres === null ? ('file' as const) : ('postgres' as const),
    async stop(closeActiveConnections?: boolean) {
      await mcp.close();
      await stop(closeActiveConnections);
    },
    async closeStorage() {
      await mcp.close();
      await postgres?.close();
    },
  });
}
