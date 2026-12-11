// Smoke an extracted, prepared release without a source checkout or startup compilation.
import { strict as assert } from 'node:assert';
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { SKILLS_REPOSITORY } from '../packages/mcp/src/skills.ts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { releaseStep, runReleaseCommand } from './release-progress.ts';

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: { root: { type: 'string' }, browser: { type: 'boolean' } },
});
if (!values.root) throw new Error('Expected --root <prepared-release>');
const root = resolve(values.root);
const manifest = await Bun.file(join(root, 'release.json')).json();
assert.equal(manifest.formatVersion, 2);
assert.match(manifest.revision, /^[a-f0-9]{40}$/);
assert.deepEqual(manifest.entrypoints.skills, {
  repository: SKILLS_REPOSITORY,
  commit: manifest.revision,
});
assert.equal(
  await Bun.file(join(root, 'skills/dbx-slides-business-value/SKILL.md')).exists(),
  false,
);
const seed = join(root, manifest.entrypoints.defaultDeck);
const original = await readFile(join(seed, 'deck.json'));
const deck = JSON.parse(original.toString());
const scratch = await mkdtemp(join(tmpdir(), 'dbx-slides-prebuilt-smoke-'));
// Preparation must reuse complete installs and never accept a failed staging attempt.
const marker = join(root, manifest.runtime.ready);
const preparedInode = (await stat(marker)).ino;
const reuse = Bun.spawn([process.execPath, join(root, manifest.runtime.prepare)], {
  cwd: root,
  stdout: 'pipe',
  stderr: 'pipe',
});
assert.equal(
  await releaseStep('Check standalone runtime preparation reuses its cache', () => reuse.exited),
  0,
);
assert.equal(await new Response(reuse.stdout).text(), '');
assert.equal(await new Response(reuse.stderr).text(), '');
assert.equal((await stat(marker)).ino, preparedInode);
const failedStage = join(scratch, 'failed-stage');
await mkdir(failedStage);
try {
  for (const file of [
    'package.json',
    manifest.runtime.lockfile,
    'release.json',
    manifest.runtime.prepare,
  ]) {
    await cp(join(root, file), join(failedStage, file));
  }
  const pkg = await Bun.file(join(failedStage, 'package.json')).json();
  pkg.dependencies.sharp = '0.0.0';
  await writeFile(join(failedStage, 'package.json'), JSON.stringify(pkg));
  const failed = Bun.spawn([process.execPath, join(failedStage, manifest.runtime.prepare)], {
    cwd: failedStage,
    stdout: 'ignore',
    stderr: 'ignore',
  });
  assert.notEqual(
    await releaseStep(
      'Check failed runtime preparation leaves no ready marker',
      () => failed.exited,
    ),
    0,
  );
  assert.equal(await Bun.file(join(failedStage, manifest.runtime.ready)).exists(), false);
  assert.equal((await stat(marker)).ino, preparedInode);
} catch (error) {
  await rm(scratch, { recursive: true, force: true });
  throw error;
}
const env = Object.fromEntries(
  Object.entries(process.env).flatMap(([key, value]) =>
    value !== undefined && !key.startsWith('DBX_SLIDES_') ? [[key, value]] : [],
  ),
);
const preload = join(scratch, 'no-runtime-build.mjs');
await Bun.write(
  preload,
  `Bun.build = () => { throw new Error('Runtime compilation is forbidden'); }; Bun.Transpiler = class { constructor() { throw new Error('Runtime transpilation is forbidden'); } };`,
);
const child = Bun.spawn(
  [
    process.execPath,
    '--preload',
    preload,
    join(root, manifest.entrypoints.serverModule),
    '--disable-file-actions',
    '--port',
    '0',
    '--base-path',
    '/api/slides/host',
    '--file-storage-dir',
    join(scratch, 'files'),
  ],
  { cwd: scratch, env, stdout: 'pipe', stderr: 'inherit' },
);
try {
  const reader = child.stdout.getReader();
  let output = '';
  let base: URL | undefined;
  base = await releaseStep(
    `Start standalone server and load pinned skills (${manifest.entrypoints.skills.repository}@${manifest.entrypoints.skills.commit})`,
    async () => {
      while (true) {
        const part = await reader.read();
        if (part.done) throw new Error(`server exited before ready: ${output}`);
        output += new TextDecoder().decode(part.value);
        const match = /Server: (http:\/\/[^\s]+)/.exec(output);
        if (match?.[1]) return new URL(match[1]);
      }
    },
  );
  const request = async (path: string, init?: RequestInit) => {
    const url = new URL(path, base);
    url.searchParams.set('user', 'release.smoke+iframe@example.com');
    if (!url.searchParams.has('deck')) url.searchParams.set('deck', deck.id);
    const response = await fetch(url, init);
    assert.equal(
      response.status,
      200,
      `${url}: ${response.status} ${await response.clone().text()}`,
    );
    return response;
  };
  const mcpUrl = new URL('mcp', base);
  mcpUrl.searchParams.set('user', 'release.smoke+iframe@example.com');
  mcpUrl.searchParams.set('deck', deck.id);
  const mcp = new Client({ name: 'release-smoke', version: '0' });
  await releaseStep('Connect to standalone HTTP MCP server', () =>
    mcp.connect(new StreamableHTTPClientTransport(mcpUrl)),
  );
  try {
    const listed = await mcp.callTool({ name: 'list_skills', arguments: {} });
    assert(JSON.stringify(listed).includes('dbx-slides-business-value'));
    assert(JSON.stringify(listed).includes('dbx-slides-api'));
    assert(JSON.stringify(listed).includes('dbx-slides-authoring'));
    assert(!JSON.stringify(listed).includes('turboslide-studio'));
    const file = await mcp.callTool({
      name: 'read_skill_file',
      arguments: { name: 'dbx-slides-business-value', path: 'references/catalog.json' },
    });
    assert.notEqual(file.isError, true);
    assert(
      (await mcp.readResource({ uri: 'skill://dbx-slides-business-value/SKILL.md' })).contents
        .length > 0,
    );
  } finally {
    await mcp.close();
  }
  const stdio = new Client({ name: 'release-stdio-smoke', version: '0' });
  const stdioTransport = new StdioClientTransport({
    command: process.execPath,
    args: [join(root, 'apps/cli/run.mjs'), 'mcp', '--deck', seed],
    cwd: scratch,
    stderr: 'inherit',
    env,
  });
  try {
    await releaseStep('Connect to standalone stdio MCP server and load skills', () =>
      stdio.connect(stdioTransport),
    );
    const listed = await stdio.callTool({ name: 'list_skills', arguments: {} });
    assert(JSON.stringify(listed).includes('dbx-slides-business-value'));
    assert(JSON.stringify(listed).includes('dbx-slides-authoring'));
    assert(!JSON.stringify(listed).includes('turboslide-studio'));
  } finally {
    await stdio.close();
    await stdioTransport.close();
  }
  const document = await (await request('api/document')).json();
  assert.equal(document.deck.id, deck.id);
  const editor = await (await request('editor')).text();
  assert(editor.includes('data-disable-file-actions="true"'));
  assert(editor.includes('<base href="/api/slides/host/">'));
  for (const asset of ['editor.js', 'editor.css', 'viewer-theme.css']) {
    assert(editor.includes(`/api/slides/host/${asset}`));
    const response = await request(asset);
    assert((await response.arrayBuffer()).byteLength > 0);
  }
  const viewer = await (await request('')).text();
  assert(viewer.includes('data:font/woff2;base64,'));
  const font = viewer.match(/\/api\/slides\/host\/fonts\/[^'")\s]+\.woff2/);
  assert(font, 'missing prefixed font URL');
  const fontResponse = await fetch(new URL(font[0], base));
  assert.equal(fontResponse.status, 200);
  assert(fontResponse.headers.get('content-type')?.includes('font/'));
  assert((await fontResponse.arrayBuffer()).byteLength > 100);
  assert(!viewer.includes("url('../assets/InterVariable-Italic.woff2')"));
  const list = await (
    await request('api/actions/deck.list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base.origin },
      body: '{}',
    })
  ).json();
  assert(list, 'deck.list returned no result');
  assert.equal((await fetch(new URL('/editor', base))).status, 404);
  assert.deepEqual(await readFile(join(seed, 'deck.json')), original);
  // The CLI's standalone HTML path must use the prebuilt viewer too.
  await runReleaseCommand(
    'Build HTML with the packaged CLI',
    [
      process.execPath,
      '--preload',
      preload,
      join(root, 'apps/cli/run.mjs'),
      'build',
      '--deck',
      seed,
      '--out',
      join(scratch, 'deck.html'),
      '--budget',
      '32',
      '--json',
    ],
    { cwd: scratch, env, capture: true },
  );
  assert((await readFile(join(scratch, 'deck.html'), 'utf8')).includes('<script>'));
  if (values.browser) {
    const { launchBrowser } = await import('../packages/headless/src/launch.ts');
    const lock = new URL('../.turboslide/e2e.lock', import.meta.url);
    await mkdir(new URL('.', lock), { recursive: true });
    await mkdir(lock);
    try {
      const launched = await launchBrowser({ probeRenderer: false });
      try {
        const page = await launched.browser.newPage({ viewport: { width: 1440, height: 900 } });
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        const editorUrl = new URL('editor', base);
        editorUrl.searchParams.set('user', 'release.smoke+iframe@example.com');
        editorUrl.searchParams.set('deck', deck.id);
        await page.goto(editorUrl.href);
        await page
          .locator('.ts-editor')
          .waitFor({ timeout: 5000 })
          .catch(async (error) => {
            throw new Error(
              `${error}; browser errors: ${errors.join('; ')}; body: ${(await page.locator('body').innerText()).slice(0, 1000)}`,
            );
          });
        assert.equal(await page.locator('[data-control="deck.name"]').count(), 0);
        await page.locator('[data-control="menubar.file"]').click();
        assert.equal(await page.locator('[data-control="menu.file.open"]').count(), 0);
        await page.keyboard.press('Escape');
        assert.deepEqual(errors, []);
        await page.goto(
          new URL(`?user=release.smoke%2Biframe%40example.com&deck=${deck.id}`, base).href,
        );
        await page.setViewportSize({ width: 296, height: 540 });
        await page.locator('#viewer').waitFor();
        for (const control of ['book', 'theme', 'full', 'help']) {
          const box = await page
            .locator(`[data-mode="${control}"], [data-act="${control}"]`)
            .boundingBox();
          assert(box && box.x >= 0 && box.x + box.width <= 296, `${control} clipped`);
        }
        assert.deepEqual(errors, []);
      } finally {
        await launched.browser.close();
      }
    } finally {
      await rm(lock, { recursive: true, force: true });
    }
  }
  console.log(
    JSON.stringify({
      version: manifest.version,
      revision: manifest.revision,
      defaultDeck: manifest.entrypoints.defaultDeck,
      deckId: deck.id,
      basePath: base.pathname,
      editor: 'ok',
      viewer: 'ok',
      assets: 'ok',
      deckList: 'ok',
      seedUnchanged: true,
    }),
  );
} finally {
  console.error('[release] Cleaning up standalone application smoke processes and files');
  child.kill('SIGTERM');
  await child.exited;
  await rm(scratch, { recursive: true, force: true });
}
