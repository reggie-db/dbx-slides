import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { INTER_ITALIC } from '@turboslide/fonts/inter';
import { workedDocument } from '@turboslide/schema/fixtures';
import { packDeckDir } from '@turboslide/store/pack';
import { inspectBundle } from '@turboslide/store/unpack';
import {
  assetBase,
  bundleDownloadPath,
  pagePath,
  VIEWER_PATHS,
  VIEWER_USER_HEADER,
} from '../src/shared.ts';
import { SERVER_ENV } from '../src/cli.ts';
import { renderViewer, startServer } from '../src/server.ts';

describe('Bun presentation server', () => {
  let root: string;
  let directory: string;
  let stateDir: string;
  let server: Awaited<ReturnType<typeof startServer>>;
  const document = workedDocument();
  const deck = {
    ...document.deck,
    id: 'first',
    title: 'Viewer test',
    assets: {},
    sections: [{ id: 'brand', name: 'Brand', slideIds: ['title', 'thesis'] }],
  };
  const request = (path = '/', options?: RequestInit) => fetch(new URL(path, server.url), options);
  const documentRequest = (user = 'local-editor', deckId = deck.id) =>
    request(`${VIEWER_PATHS.document}?${new URLSearchParams({ deck: deckId })}`, {
      headers: { [VIEWER_USER_HEADER]: user },
    });
  const dispatchAction = (
    id: string,
    input: unknown,
    user = 'local-editor',
    deckId = deck.id,
    origin = server.url.origin,
  ) =>
    request(`${VIEWER_PATHS.actions}${id}?${new URLSearchParams({ deck: deckId })}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: origin,
        [VIEWER_USER_HEADER]: user,
      },
      body: JSON.stringify(input),
    });

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'dbx-slides-viewer-'));
    directory = join(root, 'first');
    stateDir = join(root, 'state');
    for (const id of ['first', 'second']) {
      const target = join(root, id);
      await mkdir(join(target, 'slides'), { recursive: true });
      await writeFile(
        join(target, 'deck.json'),
        JSON.stringify({ ...deck, id, title: id === 'first' ? deck.title : 'Second deck' }),
      );
      for (const slideId of deck.sections[0]!.slideIds) {
        await writeFile(
          join(target, 'slides', `${slideId}.json`),
          JSON.stringify(document.slides[slideId]),
        );
      }
    }
    server = await startServer({ directory, port: 0, stateDir });
  });

  afterAll(async () => {
    await server.stop(true);
    await server.closeStorage();
    await rm(root, { recursive: true, force: true });
  });

  test('serves the viewer and editor directly without an iframe or Vite', async () => {
    const viewerRedirect = await request('/?user=reggie.pierce', { redirect: 'manual' });
    expect(viewerRedirect.status).toBe(302);
    expect(viewerRedirect.headers.get('Location')).toBe(
      '/?deck=first&slide=1&user=reggie.pierce#1',
    );
    const viewer = await request(viewerRedirect.headers.get('Location')!);
    const viewerHtml = await viewer.text();
    expect(viewer.status).toBe(200);
    expect(viewer.headers.get('Content-Security-Policy')).toBe('frame-ancestors *');
    expect(viewerHtml).toContain('id="viewer"');
    expect(viewerHtml).toContain('data-mode="grid"');
    expect(viewerHtml).toContain('data-mode="book"');
    expect(viewerHtml).not.toContain('<iframe');
    expect(viewerHtml).not.toContain('@vite/client');

    const editorRedirect = await request('/editor?user=reggie.pierce', { redirect: 'manual' });
    expect(editorRedirect.status).toBe(302);
    expect(editorRedirect.headers.get('Location')).toBe(
      '/editor?deck=first&slide=1&user=reggie.pierce',
    );
    const editor = await request(editorRedirect.headers.get('Location')!);
    const editorHtml = await editor.text();
    expect(editor.status).toBe(200);
    expect(editorHtml).toContain(VIEWER_PATHS.editorScript);
    expect(editorHtml).toContain(VIEWER_PATHS.themeCss);
    expect(editorHtml).toContain('data-user="reggie.pierce"');
    expect(editorHtml).toContain('id="gt-mark"');
    expect(editorHtml).not.toContain('<iframe');
    expect(server.hostname).toBe('127.0.0.1');

    const proxiedEditor = await request('/editor?deck=first&user=another.user', {
      headers: { [VIEWER_USER_HEADER]: 'reggie.pierce' },
    });
    expect(await proxiedEditor.text()).toContain('data-user="reggie.pierce"');
  });

  test('mounts every browser route and generated URL under one configured base path', async () => {
    const mounted = await startServer({
      directory,
      port: 0,
      stateDir: join(root, 'mounted-state'),
      basePath: '/api/slides/host/',
      disableFileActions: true,
    });
    try {
      expect(mounted.baseUrl.pathname).toBe('/api/slides/host/');
      expect((await fetch(new URL('/', mounted.url))).status).toBe(404);
      const redirect = await fetch(new URL('?user=reggie.pierce', mounted.baseUrl), {
        redirect: 'manual',
      });
      expect(redirect.headers.get('Location')).toBe(
        '/api/slides/host/?deck=first&slide=1&user=reggie.pierce#1',
      );
      const editorUrl = new URL(
        '/api/slides/host/editor?deck=first&user=reggie.pierce',
        mounted.url,
      );
      const editor = await fetch(editorUrl);
      const html = await editor.text();
      expect(html).toContain('<base href="/api/slides/host/">');
      expect(html).toContain('data-disable-file-actions="true"');
      expect(html).toContain('src="/api/slides/host/editor.js"');
      expect(html).toContain('href="/api/slides/host/editor.css"');
      expect(html).toContain('href="/api/slides/host/viewer-theme.css"');
      expect((await fetch(new URL('/api/slides/host/editor.js', mounted.url))).status).toBe(200);
      const mountedDocument = await fetch(
        new URL('/api/slides/host/api/document?deck=first', mounted.url),
      );
      expect(mountedDocument.status).toBe(200);
      const theme = await fetch(new URL('/api/slides/host/viewer-theme.css', mounted.url));
      expect(await theme.text()).not.toContain('../assets/');
      const viewer = await fetch(new URL('/api/slides/host/?deck=first', mounted.url));
      expect(viewer.status).toBe(200);
      const viewerHtml = await viewer.text();
      expect(viewerHtml).not.toContain('url("/fonts/');
      expect(viewerHtml).not.toContain("url('/fonts/");
      expect(viewerHtml).toContain('role="toolbar"');
    } finally {
      await mounted.stop(true);
      await mounted.closeStorage();
    }
  });

  test('resolves bundled deck font URLs beneath the browser mount', async () => {
    const bundled = join(import.meta.dir, '../../../decks/dbx-tools');
    const html = await renderViewer(bundled, '/api/slides/host/');
    const fontPath = html.match(/\/api\/slides\/host\/fonts\/[^'")\s]+\.woff2/);
    expect(fontPath).not.toBeNull();
    expect(html).not.toContain('url("/fonts/');
    const mounted = await startServer({
      directory: bundled,
      port: 0,
      stateDir: join(root, 'bundled-font-state'),
      basePath: '/api/slides/host/',
    });
    try {
      const font = await fetch(new URL(fontPath![0], mounted.url));
      expect(font.status).toBe(200);
      expect(font.headers.get('Content-Type')).toContain('font/');
      expect((await font.arrayBuffer()).byteLength).toBeGreaterThan(100);
    } finally {
      await mounted.stop(true);
      await mounted.closeStorage();
    }
  });

  test('adds configured styles and scripts to both page heads, reading files only at startup', async () => {
    const styleFile = join(root, 'header style.css');
    const scriptFile = join(root, 'header script.js');
    await writeFile(styleFile, '/* header style file */');
    await writeFile(scriptFile, 'window.headerFile = true;');
    const configured = await startServer({
      directory,
      port: 0,
      stateDir: join(root, 'header-state'),
      basePath: '/header-test',
      headerStyle: ['/* first inline style */', '/* second inline style */'],
      headerStyleFile: [styleFile],
      headerScript: ['window.headerInline = true;'],
      headerScriptFile: [scriptFile],
    });
    try {
      await rm(styleFile);
      await rm(scriptFile);
      const injected =
        '<style>/* first inline style */</style>\n' +
        '<style>/* second inline style */</style>\n' +
        '<style>/* header style file */</style>\n' +
        '<script>window.headerInline = true;</script>\n' +
        '<script>window.headerFile = true;</script>';
      for (const path of [VIEWER_PATHS.viewer, VIEWER_PATHS.editor]) {
        const url = new URL(`/header-test${path}?deck=first`, configured.url);
        const response = await fetch(url);
        const html = await response.text();
        expect(response.status).toBe(200);
        expect(response.headers.get('Content-Type')).toContain('text/html');
        expect(response.headers.get('Content-Security-Policy')).toBe('frame-ancestors *');
        expect(html).toContain(`${injected}</head>`);
        expect(html.indexOf(injected)).toBeLessThan(html.indexOf('<body>'));
        const head = await fetch(url, { method: 'HEAD' });
        expect(head.status).toBe(200);
        expect(await head.text()).toBe('');
      }
      const response = await fetch(
        new URL(`/header-test${VIEWER_PATHS.document}?deck=first`, configured.url),
      );
      expect(response.headers.get('Content-Type')).toContain('application/json');
      expect(await response.text()).not.toContain('window.headerInline');
    } finally {
      await configured.stop(true);
      await configured.closeStorage();
    }
  });

  test('refuses to start when a configured header file cannot be read', async () => {
    const missing = join(root, 'missing-header-source');
    for (const key of ['headerStyleFile', 'headerScriptFile'] as const) {
      await expect(startServer({ directory, port: 0, [key]: [missing] })).rejects.toThrow(missing);
    }
  });

  test('isolates persistent file users and never modifies the seed deck', async () => {
    const fileStorageDir = join(root, 'persistent-files');
    const seedBefore = await readFile(join(directory, 'slides/title.json'), 'utf8');
    let isolated = await startServer({ directory, port: 0, fileStorageDir });
    const user = 'reggie.pierce+slides@example.com';
    const get = (name: string) =>
      fetch(new URL(`${VIEWER_PATHS.document}?deck=first&user=ignored`, isolated.url), {
        headers: { [VIEWER_USER_HEADER]: name },
      });
    try {
      const before = await (await get(user)).json();
      const list = () =>
        fetch(new URL(`${VIEWER_PATHS.actions}deck.list`, isolated.url), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: isolated.url.origin,
            [VIEWER_USER_HEADER]: user,
          },
          body: '{}',
        }).then((response) => response.json());
      expect((await list()).map((row: { id: string }) => row.id)).toEqual(['first']);
      const copied = await fetch(
        new URL(`${VIEWER_PATHS.actions}deck.copy?deck=first`, isolated.url),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: isolated.url.origin,
            [VIEWER_USER_HEADER]: user,
          },
          body: JSON.stringify({
            id: 'first',
            name: 'User-created deck',
            newId: 'user-created',
            baseRevision: before.deck.revision,
          }),
        },
      );
      expect(copied.status).toBe(200);
      const ownedIds = (await list()).map((row: { id: string }) => row.id);
      expect(ownedIds).toHaveLength(2);
      const saved = await fetch(
        new URL(`${VIEWER_PATHS.actions}slide.update?deck=first&user=ignored`, isolated.url),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: isolated.url.origin,
            [VIEWER_USER_HEADER]: user,
          },
          body: JSON.stringify({
            slideId: 'title',
            mutations: [
              {
                op: 'slide.set',
                slideId: 'title',
                path: '/heading',
                value: 'Private persistent heading',
              },
            ],
            baseRevision: before.deck.revision,
          }),
        },
      );
      expect(saved.status).toBe(200);
      expect((await (await get(user)).json()).slides.title.heading).toBe(
        'Private persistent heading',
      );
      expect((await (await get('another@example.com')).json()).slides.title.heading).not.toBe(
        'Private persistent heading',
      );
      await isolated.stop(true);
      await isolated.closeStorage();
      isolated = await startServer({ directory, port: 0, fileStorageDir });
      expect((await list()).map((row: { id: string }) => row.id)).toEqual(ownedIds);
      expect((await (await get(user)).json()).slides.title.heading).toBe(
        'Private persistent heading',
      );
      expect(await readFile(join(directory, 'slides/title.json'), 'utf8')).toBe(seedBefore);
    } finally {
      await isolated.stop(true);
      await isolated.closeStorage();
    }
  });

  test('starts the package CLI from another directory and serves its browser assets', async () => {
    await writeFile(join(root, 'cli-header.css'), '/* header from CLI file */');
    await writeFile(join(root, 'cli-header.js'), 'window.headerFromCliFile = true;');
    const child = Bun.spawn(
      [
        process.execPath,
        fileURLToPath(new URL('../bin/dbx-slides-server.mjs', import.meta.url)),
        '--header-style',
        '/* header from CLI */',
        '--header-style-file',
        'cli-header.css',
        '--header-script',
        'window.headerFromCli = true;',
        '--header-script-file',
        'cli-header.js',
      ],
      {
        cwd: root,
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter(
              ([key]) => !key.startsWith('DBX_SLIDES_') && !key.startsWith('TURBOSLIDE_POSTGRES_'),
            ),
          ),
          TURBOSLIDE_DECK: '/not/the/server/deck',
          [SERVER_ENV.deck]: directory,
          [SERVER_ENV.port]: '0',
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );
    const reader = child.stdout.getReader();
    const decoder = new TextDecoder();
    let output = '';
    try {
      let origin: string | undefined;
      while (origin === undefined) {
        const chunk = await reader.read();
        if (chunk.done) {
          throw new Error(
            `Server CLI exited before startup: ${await new Response(child.stderr).text()}`,
          );
        }
        output += decoder.decode(chunk.value, { stream: true });
        origin = /^Server: (http:\/\/127\.0\.0\.1:\d+\/)/m.exec(output)?.[1];
      }
      const loaded = await fetch(new URL(VIEWER_PATHS.document + '?deck=first', origin));
      expect(loaded.status).toBe(200);
      expect(output).toContain('Storage: files');
      for (const path of [VIEWER_PATHS.viewer, VIEWER_PATHS.editor]) {
        const html = await (await fetch(new URL(`${path}?deck=first`, origin))).text();
        expect(html).toContain(
          '<style>/* header from CLI */</style>\n' +
            '<style>/* header from CLI file */</style>\n' +
            '<script>window.headerFromCli = true;</script>\n' +
            '<script>window.headerFromCliFile = true;</script></head>',
        );
      }
      for (const asset of [
        VIEWER_PATHS.editorScript,
        VIEWER_PATHS.editorCss,
        VIEWER_PATHS.themeCss,
      ]) {
        const response = await fetch(new URL(asset, origin));
        expect(response.status).toBe(200);
        expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
      }
    } finally {
      await reader.cancel();
      child.kill('SIGTERM');
      expect(await child.exited).toBe(0);
    }
  });

  test('rejects programmatic PostgreSQL source conflicts before opening a database', async () => {
    await expect(
      startServer({
        directory,
        port: 0,
        postgresConnectionUri: 'postgresql://127.0.0.1/slides',
        postgresConnectionEndpoint: {
          url: 'http://127.0.0.1:8000/api/lakebase/connection',
          bearerTokenFile: '/missing/broker.token',
        },
      }),
    ).rejects.toThrow('Choose either postgresConnectionUri or postgresConnectionEndpoint');
  });

  test('uses the query user as the action author', async () => {
    const before = await (await documentRequest('reggie.pierce')).json();
    const saved = await dispatchAction(
      'slide.update',
      {
        slideId: 'title',
        mutations: [
          {
            op: 'slide.set',
            slideId: 'title',
            path: '/heading',
            value: 'Saved through the direct editor',
          },
        ],
        baseRevision: before.deck.revision,
      },
      'reggie.pierce',
    );
    expect(saved.status).toBe(200);
    const versions = (await readdir(join(directory, 'versions')))
      .filter((file) => /^\d+\.json$/.test(file))
      .sort((left, right) => Number.parseInt(left) - Number.parseInt(right));
    const latest = JSON.parse(
      await readFile(join(directory, 'versions', versions.at(-1)!), 'utf8'),
    );
    expect(latest.author).toEqual({
      kind: 'human',
      name: 'reggie.pierce',
      principalId: 'local:reggie.pierce',
    });
  });

  test('lists, copies and opens presentations through the native file controls', async () => {
    const listed = await dispatchAction('deck.list', {}, 'reggie.pierce');
    expect(listed.status).toBe(200);
    expect((await listed.json()).map((row: { id: string }) => row.id)).toEqual(
      expect.arrayContaining(['first', 'second']),
    );

    const before = await (await documentRequest('reggie.pierce')).json();
    const copied = await dispatchAction(
      'deck.copy',
      {
        id: 'first',
        name: 'Direct copy',
        newId: 'direct-copy',
        baseRevision: before.deck.revision,
      },
      'reggie.pierce',
    );
    expect(copied.status).toBe(200);
    expect(await copied.json()).toMatchObject({ deckId: 'direct-copy', title: 'Direct copy' });

    const opened = await request('/edit/direct-copy?user=reggie.pierce', { redirect: 'manual' });
    expect(opened.status).toBe(302);
    expect(opened.headers.get('Location')).toBe(
      '/editor?deck=direct-copy&slide=1&user=reggie.pierce',
    );
  });

  test('uploads a bundle and lists it immediately', async () => {
    const packed = packDeckDir(directory);
    const response = await request(VIEWER_PATHS.bundleUpload, {
      method: 'POST',
      headers: {
        Origin: server.url.origin,
        'Content-Type': 'application/zip',
        [VIEWER_USER_HEADER]: 'reggie.pierce',
      },
      body: new Blob([packed.zip], { type: 'application/zip' }),
    });
    expect(response.status).toBe(201);
    const uploaded = await response.json();
    expect(uploaded.id).toBe('first-2');
    const listed = await dispatchAction('deck.list', {}, 'reggie.pierce');
    expect((await listed.json()).map((row: { id: string }) => row.id)).toContain('first-2');
  });

  test('downloads a user-scoped bundle through the editor route', async () => {
    const response = await request(bundleDownloadPath('first', 'reggie.pierce'));
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/zip');
    expect(response.headers.get('Content-Disposition')).toMatch(
      /^attachment; filename="first-r\d+\.zip"$/,
    );
    const inspected = inspectBundle(new Uint8Array(await response.arrayBuffer()));
    expect(inspected.manifest).toMatchObject({ deckId: 'first', title: 'Viewer test' });

    expect((await request(bundleDownloadPath('does-not-exist', 'reggie.pierce'))).status).toBe(404);
  });

  test('does not expose arbitrary files through the export download route', async () => {
    const outside = join(root, 'outside.pptx');
    await writeFile(outside, 'not a presentation');
    const response = await request(
      `${VIEWER_PATHS.exportFile}?${new URLSearchParams({
        deck: 'first',
        file: outside,
      })}`,
    );
    expect(response.status).toBe(404);
  });

  test('rejects malformed identities, cross-origin writes and unknown presentations', async () => {
    expect((await request('/?user=../reggie')).status).toBe(400);
    expect(
      (await dispatchAction('slide.update', {}, 'reggie', 'first', 'https://other.example')).status,
    ).toBe(403);
    expect((await request('/?deck=does-not-exist')).status).toBe(404);
    expect(
      (await request('/', { headers: { Host: 'public.example', 'X-Forwarded-Host': 'localhost' } }))
        .status,
    ).toBe(403);
  });

  test('serves assets and fonts while blocking unlisted files and symlinks', async () => {
    const asset = document.deck.assets['site-home']!;
    await mkdir(join(directory, 'assets'), { recursive: true });
    await writeFile(join(directory, 'assets/site-home-light.jpg'), 'public asset');
    await writeFile(join(root, 'private.txt'), 'private');
    await symlink(join(root, 'private.txt'), join(directory, 'assets/site-home-dark.jpg'));
    await writeFile(
      join(directory, 'deck.json'),
      JSON.stringify({
        ...JSON.parse(await readFile(join(directory, 'deck.json'), 'utf8')),
        assets: { [asset.id]: asset },
      }),
    );
    const response = await request(
      `${assetBase('first', 'reggie.pierce')}assets/site-home-light.jpg`,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('public asset');
    expect(
      (await request(`${assetBase('first', 'reggie.pierce')}assets/site-home-dark.jpg`)).status,
    ).toBe(404);
    expect((await request(`${assetBase('first', 'reggie.pierce')}deck.json`)).status).toBe(404);
    expect(
      (
        await request(`${assetBase('first', 'another.user')}assets/site-home-light.jpg`, {
          headers: { [VIEWER_USER_HEADER]: 'reggie.pierce' },
        })
      ).status,
    ).toBe(404);

    const font = await request(`/assets/${INTER_ITALIC.file}`);
    expect(font.status).toBe(200);
    expect((await font.arrayBuffer()).byteLength).toBe(INTER_ITALIC.bytes);
    await writeFile(
      join(directory, 'deck.json'),
      JSON.stringify({
        ...JSON.parse(await readFile(join(directory, 'deck.json'), 'utf8')),
        assets: {},
      }),
    );
  });

  test('supports HEAD and does not expose unrelated server surfaces', async () => {
    const head = await request('/?deck=first', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    for (const path of ['/deck.json', '/api/agent', '/openapi.json', '/frame/viewer']) {
      expect((await request(path)).status).toBe(404);
    }
  });

  test('shares direct page paths', () => {
    expect(pagePath('editor', 'second', 2)).toBe('/editor?deck=second&slide=2&user=local-editor');
    expect(pagePath('viewer', 'second', 2, 'reggie.pierce')).toBe(
      '/?deck=second&slide=2&user=reggie.pierce#2',
    );
    expect(pagePath('viewer', 'second', 2, 'reggie.pierce', { present: true })).toBe(
      '/?deck=second&slide=2&user=reggie.pierce&present=1#2',
    );
    expect(assetBase('second', 'reggie.pierce')).toBe('/deck-assets/reggie.pierce/second/');
    expect(bundleDownloadPath('second', 'reggie.pierce')).toBe(
      '/api/decks/second/bundle?user=reggie.pierce',
    );
  });

  test('fails rather than silently omitting missing slides', async () => {
    const missing = join(root, 'missing');
    await mkdir(join(missing, 'slides'), { recursive: true });
    await writeFile(join(missing, 'deck.json'), JSON.stringify(deck));
    await writeFile(join(missing, 'slides/title.json'), JSON.stringify(document.slides.title));
    await expect(renderViewer(missing)).rejects.toThrow('Missing slides: thesis');
  });
});
