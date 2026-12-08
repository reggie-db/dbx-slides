#!/usr/bin/env bun

// Loopback viewer and editor over the native renderer, editor and action dispatcher (SPEC 5.2, 5.3, 7.1).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';

import { createDispatcher } from '../packages/agent/src/dispatch.ts';
import { bindRequestAuthor } from '../packages/agent/src/http/auth.ts';
import { handleActionRequest, isLocalRequest } from '../packages/agent/src/http/dispatch.ts';
import { errorResponse, refuse } from '../packages/agent/src/http/errors.ts';
import { inlineAssets } from '../apps/cli/src/assets.ts';
import { registerDeckActions } from '../apps/cli/src/commands/deck.ts';
import type { DeckCopyInput, DeckIdInput, DeckListInput } from '../apps/cli/src/commands/deck.ts';
import { derivedDir, findDeckDir, loadDeck } from '../apps/cli/src/deck-files.ts';
import { lintLists } from '../apps/cli/src/deps/theme.ts';
import { assetFiles, registerStoreActions } from '../apps/cli/src/store-actions.ts';
import { BUNDLE_MAX_BYTES, BUNDLE_MEDIA_TYPE } from '../packages/store/src/bundle.ts';
import { noteFreshDeck, pushDeckDir } from '../packages/store/src/blob-store.ts';
import type { BlobClient } from '../packages/store/src/blob-store.ts';
import { postgresBlobClient } from '../packages/store/src/blob-postgres.ts';
import { scopedBlobClient } from '../packages/store/src/blob-scope.ts';
import { openFileStore } from '../packages/store/src/file-store.ts';
import { checkRevision, openHostedDecks } from '../packages/store/src/hosted.ts';
import type { HostedDecks } from '../packages/store/src/hosted.ts';
import { packDeckDir } from '../packages/store/src/pack.ts';
import { directorySeed } from '../packages/store/src/seed.ts';
import type { DeckStore } from '../packages/store/src/store.ts';
import {
  copyDeck,
  createDeck,
  listDeckHeads,
  removeDeck,
  readDefaultTemplateId,
  restoreDeck,
  StaleRevisionError,
  trashDeck,
} from '../packages/store/src/templates.ts';
import type {
  CopyDeckInput,
  CopyDeckResult,
  CreateDeckInput,
} from '../packages/store/src/templates.ts';
import { unpackBundle } from '../packages/store/src/unpack.ts';
import { catalogFont } from '../packages/fonts/src/catalog.ts';
import { fontFileUrl } from '../packages/fonts/src/catalog-node.ts';
import { INTER_ITALIC, INTER_ITALIC_WOFF2 } from '../packages/fonts/src/inter.ts';
import { FONTS_ROUTE, fontFilePath, parseStylesheetPath } from '../packages/fonts/src/names.ts';
import { BLOCK_CSS } from '../packages/render/src/block-css.ts';
import { fontsCss } from '../packages/render/src/fonts.ts';
import { escapeText } from '../packages/render/src/html.ts';
import { loadPurifierFor } from '../packages/render/src/sanitize/html.ts';
import { renderStandalone, themeBootScript } from '../packages/render/src/standalone.ts';
import { loadThemeBundle } from '../packages/render/src/theme-node.ts';
import { deckAppearance } from '../packages/schema/src/deck.ts';
import { ConflictError } from '../packages/schema/src/errors.ts';
import { FONT_IDS, isFontId } from '../packages/schema/src/fonts.ts';
import { standaloneChromeHtml } from '../packages/viewer/standalone/chrome.ts';
import {
  assetBase,
  pagePath,
  viewerIdentity,
  VIEWER_PATHS,
  VIEWER_USER_HEADER,
} from './viewer-shared.ts';
import type { ViewerIdentity } from './viewer-shared.ts';

const HELP = `Usage: bun run viewer [--deck <directory>] [--port <port>] [--postgres-url <url>]

View presentations at / and edit them at /editor without Vite.
Defaults to decks/gt-brand on http://127.0.0.1:4321.
With --postgres-url, ?user=<name> selects an isolated PostgreSQL namespace.
The normal viewer and unbranded editor can be placed in an iframe without parent-page messaging.
`;

const runtime = new Bun.Transpiler({ loader: 'ts', target: 'browser' }).transformSync(
  readFileSync(new URL('../packages/viewer/standalone/runtime.ts', import.meta.url), 'utf8'),
);
const bundle = loadThemeBundle();
const editorBrandCss = readFileSync(
  new URL('../packages/chrome/src/brand.css', import.meta.url),
  'utf8',
);

// Only catalogued font files are reachable. Deck files and arbitrary filesystem paths are not.
const fonts = new Map(
  FONT_IDS.flatMap((id) =>
    catalogFont(id).files.map(
      (file) => [fontFilePath(id, file.file), fontFileUrl(id, file.file)] as const,
    ),
  ),
);
fonts.set(`/assets/${INTER_ITALIC.file}`, INTER_ITALIC_WOFF2);

export async function renderViewer(directory: string): Promise<string> {
  const loaded = loadDeck(directory);
  if (loaded.missing.length > 0) {
    throw new Error(`Missing slides: ${loaded.missing.join(', ')}`);
  }
  if (loaded.order.length === 0) throw new Error('The deck has no slides');
  await loadPurifierFor(loaded.deck, Object.values(loaded.slides));
  const assets = await inlineAssets(directory, loaded.deck.assets);
  if (assets.failed.length > 0) {
    throw new Error(assets.failed.map((asset) => `${asset.path}: ${asset.error}`).join('\n'));
  }
  const rendered = renderStandalone(loaded.deck, Object.values(loaded.slides), {
    bundle,
    assetUris: assets.uris,
    runtime,
    chromeHtml: standaloneChromeHtml(loaded.deck.title),
  });
  if (rendered.missing.length > 0) {
    throw new Error(`Cannot display deck: ${rendered.missing.join(', ')}`);
  }
  if (rendered.slides.length === 0) throw new Error('The deck has no visible slides');
  for (const warning of rendered.warnings) console.warn(`viewer: ${warning}`);
  return rendered.html;
}

async function browserBundles(): Promise<Map<string, Blob>> {
  const result = await Bun.build({
    entrypoints: [new URL('./viewer-editor.tsx', import.meta.url).pathname],
    target: 'browser',
    format: 'esm',
    splitting: false,
    minify: true,
    sourcemap: 'none',
  });
  if (!result.success) {
    throw new Error(`Cannot bundle the viewer:\n${result.logs.map(String).join('\n')}`);
  }
  return new Map(result.outputs.map((output) => [`/${output.path.split('/').pop()}`, output]));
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
  const relative = pathname.slice(VIEWER_PATHS.assets.length);
  const userEnd = relative.indexOf('/');
  const deckEnd = userEnd < 0 ? -1 : relative.indexOf('/', userEnd + 1);
  if (userEnd <= 0 || deckEnd <= userEnd + 1) {
    throw new TypeError('Invalid asset path');
  }
  try {
    return {
      user: decodeURIComponent(relative.slice(0, userEnd)),
      deckId: decodeURIComponent(relative.slice(userEnd + 1, deckEnd)),
    };
  } catch {
    throw new TypeError('Invalid asset path');
  }
}

export type ViewerOptions = {
  directory: string;
  port: number;
  stateDir?: string;
  postgresUrl?: string;
  /** A separate mirror per test or process. The default is under the viewer state directory. */
  overlayRoot?: string;
};

type ViewerDeck = { directory: string; title: string };
type ViewerBackend = {
  store: DeckStore;
  dispatcher: ReturnType<typeof createDispatcher>;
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

function postgresLocation(raw: string): string {
  const url = new URL(raw);
  return `${url.protocol}//${url.host}${url.pathname}`;
}

export async function startViewer(options: ViewerOptions) {
  const directory = realpathSync(options.directory);
  const stateDir = resolve(options.stateDir ?? derivedDir(directory, process.cwd()));
  const seedDeckId = loadDeck(directory).deck.id;
  const sourceDecksDir = dirname(directory);
  const seedFolders = readdirSync(sourceDecksDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        (entry.name === 'templates' || existsSync(join(sourceDecksDir, entry.name, 'deck.json'))),
    )
    .map((entry) => entry.name);
  const seed = directorySeed(sourceDecksDir, { only: seedFolders });
  const postgres =
    options.postgresUrl === undefined ? null : await postgresBlobClient(options.postgresUrl);
  const storageId =
    options.postgresUrl === undefined
      ? null
      : digest(`${postgresLocation(options.postgresUrl)}\0${sourceDecksDir}`);
  const overlayBase = resolve(
    options.overlayRoot ?? join(stateDir, 'viewer-postgres', storageId ?? 'files'),
  );
  const bundles = await browserBundles();
  const contexts = new Map<string, Promise<ViewerContext>>();

  const createContext = async (identity: ViewerIdentity): Promise<ViewerContext> => {
    const scoped = postgres === null ? null : scopedBlobClient(postgres, identity.principalId);
    const hosted =
      scoped === null
        ? null
        : openHostedDecks({
            selection: {
              kind: 'blob',
              reason: 'the viewer PostgreSQL flag',
              persistent: true,
              blob: true,
            },
            workspaceDecksDir: null,
            overlayRoot: join(overlayBase, digest(identity.principalId)),
            seed,
            blob: scoped,
            log: (line) => console.log(`viewer: ${line}`),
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
          const { store } = await ensureDeck(id);
          const dispatcher = createDispatcher();
          const deps = { store, lint: lintLists() };
          registerStoreActions(dispatcher, deps);
          registerDeckActions(dispatcher, { ...deps, decksDir });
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
            return hosted === null
              ? listDeckHeads(decksDir, includeTrashed ? { includeTrashed: true } : {})
              : hosted.list(includeTrashed ? { includeTrashed: true } : {});
          });
          dispatcher.register('deck.copy', async (input) => {
            const { baseRevision, ...copy } = input as DeckCopyInput;
            if (!decks.has(copy.id)) throw new RangeError('Unknown presentation');
            try {
              let result: CopyDeckResult;
              if (hosted === null) {
                checkRevision(decksDir, copy.id, baseRevision);
                result = copyDeck(decksDir, copy as CopyDeckInput);
              } else {
                result = await hosted.copy(copy as CopyDeckInput, baseRevision);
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
            const { id: deckId, baseRevision, confirm } = input as DeckIdInput & { confirm: true };
            if (confirm !== true) throw new TypeError('deck.remove needs confirm: true');
            try {
              const result =
                hosted === null
                  ? removeDeck(decksDir, deckId, { baseRevision })
                  : await hosted.remove(deckId, baseRevision);
              backends.delete(deckId);
              await refreshDecks();
              return result;
            } catch (error) {
              return mapStale(error);
            }
          });
          return { store, dispatcher };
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
    const key = postgres === null ? 'files' : identity.principalId;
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

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: options.port,
    async fetch(request) {
      const headers = {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': 'frame-ancestors *',
      };
      const url = new URL(request.url);
      const path = url.pathname;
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
        return new Response(
          'user must be 1 to 120 letters, numbers, dots, underscores or hyphens',
          {
            status: 400,
            headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
          },
        );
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
                log: (line) => console.log(`viewer: ${line}`),
              });
              await noteFreshDeck(context.blob, result.deckId, new Date().toISOString(), (line) =>
                console.log(`viewer: ${line}`),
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
          headers: { ...headers, Location: pagePath('editor', editId, 1, identity.user) },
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
          return new Response(request.method === 'HEAD' ? null : fontsCss(parsed.ids), {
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
        console.error(`viewer: ${message}`);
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
            Location: pagePath(mode, id, slide, identity.user),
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
        if (path === VIEWER_PATHS.viewer) {
          await context.ensureDeck(id);
          const html = await renderViewer(deck.directory);
          return new Response(request.method === 'HEAD' ? null : html, {
            headers: {
              ...headers,
              'Content-Type': 'text/html; charset=utf-8',
            },
          });
        }
        if (path === VIEWER_PATHS.editor) {
          await context.ensureDeck(id);
          const current = loadDeck(deck.directory).deck;
          const html = page(
            current.title,
            `${bundle.sprite}<div id="root" data-user="${escapeText(identity.user)}"></div>`,
            VIEWER_PATHS.editorScript,
            VIEWER_PATHS.editorCss,
            `<script>${themeBootScript(deckAppearance(current))}</script><link rel="stylesheet" href="${VIEWER_PATHS.themeCss}">`,
          );
          return new Response(request.method === 'HEAD' ? null : html, {
            headers: {
              ...headers,
              'Content-Type': 'text/html; charset=utf-8',
            },
          });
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
          const allowed = new Map(
            Object.values(loaded.deck.assets)
              .flatMap((asset) => assetFiles(asset))
              .map((assetFile) => [`${assetBase(id, identity.user)}${assetFile}`, assetFile]),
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
            const within = relative(deck.directory, target);
            if (within !== '..' && !within.startsWith(`..${sep}`) && !within.startsWith(sep)) {
              return new Response(request.method === 'HEAD' ? null : Bun.file(target), { headers });
            }
          }
          return new Response('Not found', { status: 404, headers });
        }
        return new Response('Not found', { status: 404, headers });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`viewer: ${message}`);
        return new Response(`Cannot display deck:\n${message}`, {
          status: 500,
          headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    },
  });

  return Object.assign(server, {
    storage: postgres === null ? ('file' as const) : ('postgres' as const),
    async closeStorage() {
      await postgres?.close();
    },
  });
}

export type ViewerCliOptions = {
  deck?: string;
  port: number;
  postgresUrl?: string;
  help: boolean;
};

export function parseViewerArgs(args: string[]): ViewerCliOptions {
  const { values } = parseArgs({
    args,
    options: {
      deck: { type: 'string' },
      port: { type: 'string', default: '4321' },
      'postgres-url': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
  });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('--port must be an integer from 0 to 65535');
  }
  return {
    ...(values.deck === undefined ? {} : { deck: values.deck }),
    port,
    ...(values['postgres-url'] === undefined ? {} : { postgresUrl: values['postgres-url'] }),
    help: values.help ?? false,
  };
}

async function main(): Promise<void> {
  const options = parseViewerArgs(Bun.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return;
  }
  const { port, postgresUrl } = options;
  const directory = findDeckDir(process.cwd(), options.deck);
  const server = await startViewer({
    directory,
    port,
    ...(postgresUrl === undefined ? {} : { postgresUrl }),
  });
  console.log(
    `Viewer: ${server.url}\nDeck: ${directory}\nStorage: ${server.storage === 'postgres' ? 'PostgreSQL, scoped by ?user=' : 'files'}\nEditor: ${new URL('/editor', server.url)}\nPress Ctrl+C to stop.`,
  );
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await server.stop(true);
    await server.closeStorage();
  };
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error('viewer:', error);
    process.exitCode = 1;
  });
}
