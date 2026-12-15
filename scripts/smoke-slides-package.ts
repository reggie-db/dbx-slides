// Exercise the published launcher and runtime from disposable, isolated package installs.
import { strict as assert } from 'node:assert';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type * as Slides from '../packages/slides/src/slides.ts';
import {
  SERVER_PACKAGE,
  SLIDES_PACKAGE,
  RUNTIME_CACHE_ENV,
  serverArchiveName,
} from '../packages/slides/src/protocol.ts';
import type { RuntimeRelease } from '../packages/slides/src/protocol.ts';
import { SKILLS_ENV, SlidesOptionsSchema } from '../packages/slides/src/options.ts';
import { releaseStep, runReleaseCommand } from './release-progress.ts';

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    client: { type: 'string' },
    server: { type: 'string' },
  },
});
if (!values.client) throw new Error('Expected --client <tgz path or https URL> [--server <tgz>]');
const clientArchive = values.client.startsWith('https://') ? values.client : resolve(values.client);
const serverArchive = values.server ? resolve(values.server) : undefined;
const scratch = await mkdtemp(join(tmpdir(), 'slides-package-smoke-'));
const nativeFetch = globalThis.fetch;
let running: Slides.SlidesServer | undefined;
let cli: ReturnType<typeof Bun.spawn> | undefined;
try {
  await writeFile(
    join(scratch, 'package.json'),
    JSON.stringify({
      private: true,
      type: 'module',
      dependencies: { [SLIDES_PACKAGE]: clientArchive },
    }),
  );
  await runReleaseCommand(
    'Install launcher in a disposable consumer',
    [process.execPath, 'install'],
    {
      cwd: scratch,
    },
  );
  const pkgRoot = join(scratch, 'node_modules', SLIDES_PACKAGE);
  const slides: typeof Slides = await import(pathToFileURL(join(pkgRoot, 'dist/slides.js')).href);
  const release: RuntimeRelease = JSON.parse(await readFile(join(pkgRoot, 'runtime.json'), 'utf8'));
  let downloads = 0;
  // A local server archive substitutes only transport. Omit it to test the public GitHub download.
  // init() always performs real hash/extract/prepare/locking.
  const asset = `https://github.com/${release.repository}/releases/download/v${release.version}/${serverArchiveName(release.version)}`;
  globalThis.fetch = Object.assign(async (...args: Parameters<typeof fetch>) => {
    if (String(args[0]) === asset) {
      downloads++;
      if (serverArchive) return new Response(Bun.file(serverArchive));
    }
    return nativeFetch(...args);
  }, nativeFetch);
  const cacheHome = join(scratch, 'cache');
  const config = { cacheDir: cacheHome, cwd: scratch };
  const [first, second] = await releaseStep(
    `Install and prepare isolated runtime (${serverArchive ? 'local archive' : 'GitHub download'})`,
    () => Promise.all([slides.init(config), slides.init(config)]),
  );
  assert.equal(first.root, second.root);
  assert.equal(downloads, 1);
  const marker = join(first.root, '.runtime-ready.json');
  const inode = (await stat(marker)).ino;
  await releaseStep('Verify completed runtime cache is reused', () => slides.init(config));
  assert.equal((await stat(marker)).ino, inode);
  const runtime = JSON.parse(await readFile(join(first.root, 'package.json'), 'utf8'));
  assert.equal(runtime.name, SERVER_PACKAGE);
  assert.equal(runtime.dependencies['playwright-core'], '1.62.1');
  assert(!(await Bun.file(join(first.root, 'apps/cli/run.mjs')).exists()));
  // Exercise an uncached release commit, not a warm developer machine's skill snapshot.
  const skillsCacheDir = join(scratch, 'skills');
  const options = {
    port: 0,
    basePath: '/api/slides/host',
    disableFileActions: true,
    skillsCacheDir,
  };
  running = await releaseStep(
    `Start packaged server and load cold skills from GitHub (${release.repository}@${release.revision}; a cold Git fetch can take several minutes)`,
    () => slides.start({ ...config, options }),
  );
  console.error('[release] Packaged server is ready; checking editor assets and MCP skills');
  assert.equal(running.mcpPath, '/api/slides/host/mcp');
  assert.equal((await fetch(new URL('/health', running.url))).status, 404);
  const editor = await fetch(running.editorUrl);
  assert.equal(editor.status, 200);
  const html = await editor.text();
  assert(html.includes('data-disable-file-actions="true"'));
  for (const asset of ['editor.js', 'editor.css', 'viewer-theme.css']) {
    const response: Response = await fetch(new URL(asset, running.url));
    assert.equal(response.status, 200);
    assert((await response.arrayBuffer()).byteLength > 0);
  }
  const registry = await releaseStep('Read packaged server skills', () => running!.skills());
  assert(registry.skills.length >= 5);
  assert(registry.skills.every((entry) => entry.frontmatter.name.startsWith('dbx-slides-')));
  assert(!registry.skills.some((entry) => entry.frontmatter.name.includes('studio')));
  const skill = registry.skills[0]!;
  assert((await running.readSkill(skill.uri)).contents.length > 0);
  const mcp = new Client({ name: 'slides-package-smoke', version: '0' });
  await releaseStep('Connect to packaged MCP server', () =>
    mcp.connect(new StreamableHTTPClientTransport(running!.mcpUrl)),
  );
  try {
    const tools = await releaseStep('Discover MCP tools', () => mcp.listTools());
    assert(tools.tools.some((tool) => tool.name === 'list_skills'));
    assert(tools.tools.some((tool) => tool.name === 'deck_render'));
    assert(tools.tools.some((tool) => tool.name === 'deck_sheet'));
    const listed = await releaseStep('Call MCP list_skills', () =>
      mcp.callTool({ name: 'list_skills', arguments: {} }),
    );
    assert.notEqual(listed.isError, true);
    assert(JSON.stringify(listed).includes(skill.frontmatter.name));
  } finally {
    await mcp.close();
  }
  const pid = running.pid;
  await releaseStep('Verify packaged server shutdown', () =>
    Promise.all([running!.close(), running!.close()]),
  );
  await running.closed;
  assert.throws(() => process.kill(pid, 0));
  const help = await runReleaseCommand(
    'Check installed launcher help',
    [process.execPath, join(pkgRoot, 'dist/bin.js'), '--help'],
    { cwd: scratch, capture: true },
  );
  assert(help.includes('--postgres-schema'));
  const command = Bun.spawn(
    [
      process.execPath,
      join(pkgRoot, 'dist/bin.js'),
      '--port',
      '0',
      '--file-storage-dir',
      join(scratch, 'cli-storage'),
    ],
    {
      cwd: scratch,
      env: {
        ...process.env,
        [RUNTIME_CACHE_ENV]: cacheHome,
        [SKILLS_ENV.cacheDir]: skillsCacheDir,
      },
      stdout: 'pipe',
      stderr: 'inherit',
    },
  );
  cli = command;
  let output = '';
  await releaseStep('Start installed CLI and wait for its editor URL', async () => {
    for await (const chunk of command.stdout) {
      output += new TextDecoder().decode(chunk);
      if (output.includes('Editor:')) break;
    }
  });
  assert.match(output, /Server: http:\/\/127\.0\.0\.1:/);
  command.kill('SIGTERM');
  assert.equal(await command.exited, 0);
  // Never stop another checkout's server merely to test the CLI's default port locally.
  const defaultPortAvailable = await new Promise<boolean>((done, fail) => {
    const probe = createServer();
    probe.once('error', (error) => {
      if ('code' in error && error.code === 'EADDRINUSE') done(false);
      else fail(error);
    });
    probe.listen(SlidesOptionsSchema.parse({}).port, '127.0.0.1', () =>
      probe.close(() => done(true)),
    );
  });
  if (defaultPortAvailable) {
    running = await releaseStep('Check server startup on the default port', () =>
      slides.start(config),
    );
    assert.equal((await fetch(running.editorUrl)).status, 200);
    await running.close();
  }
  console.log(
    JSON.stringify({
      result: 'pass',
      version: release.version,
      revision: release.revision,
      downloads,
      skills: registry.skills.length,
      defaultStart: defaultPortAvailable ? 'pass' : 'skipped: default port already in use',
    }),
  );
} finally {
  console.error('[release] Cleaning up disposable package smoke processes and files');
  globalThis.fetch = nativeFetch;
  cli?.kill();
  if (cli) await cli.exited;
  await running?.close();
  await rm(scratch, { recursive: true, force: true });
}
