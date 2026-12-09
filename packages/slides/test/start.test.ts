import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { c } from 'tar';
import { installRuntime } from '../src/install.ts';
import { start } from '../src/slides.ts';
import {
  CHILD_MODULE,
  DEPENDENCY_LOCK,
  PREPARE_MODULE,
  READY_FILE,
  RELEASE_FILE,
  SERVER_PACKAGE,
} from '../src/protocol.ts';
import type { RuntimeRelease } from '../src/protocol.ts';
import { SERVER_ENV } from '../src/options.ts';

const scratch: string[] = [];
afterEach(async () => {
  await Promise.all(scratch.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'slides-start-test-'));
  scratch.push(dir);
  const source = join(dir, 'source', 'package');
  await mkdir(dirname(join(source, CHILD_MODULE)), { recursive: true });
  const release: RuntimeRelease = {
    repository: 'reggie-db/dbx-slides',
    version: '1.0.0',
    revision: 'a'.repeat(40),
    sha256: '0'.repeat(64),
    minimumBunVersion: '1.4.4',
  };
  await writeFile(
    join(source, RELEASE_FILE),
    JSON.stringify({
      name: SERVER_PACKAGE,
      version: release.version,
      revision: release.revision,
      formatVersion: 3,
      runtime: {
        minimumVersion: release.minimumBunVersion,
        prepare: PREPARE_MODULE,
        ready: READY_FILE,
        lockfile: DEPENDENCY_LOCK,
      },
      entrypoints: { childModule: CHILD_MODULE },
    }),
  );
  for (const file of [PREPARE_MODULE, 'package.json', DEPENDENCY_LOCK])
    await writeFile(join(source, file), '');
  await writeFile(
    join(source, CHILD_MODULE),
    `
let options;
const server = Bun.serve({ port: 0, hostname: '127.0.0.1',
  fetch: () => Response.json({ ready: true }) });
process.on('message', (message) => {
  if (message.type === 'start') {
    options = message.options;
    if (options.deck === 'exit') { process.exit(1); }
    if (options.deck === 'error') { process.send({ type: 'error', message: 'private detail' }); return; }
    const url = options.deck === 'unsafe' ? 'https://example.com' :
      new URL((options.basePath ?? '') + '/', server.url).href;
    process.send({ type: 'ready', url });
  } else if (message.type === 'close') {
    server.stop(true); process.disconnect();
  } else if (message.type === 'skills') {
    if (message.uri === 'missing') { process.send({ type: 'skills-error', id: message.id }); return; }
    const result = message.uri ?
      { contents: [{ uri: message.uri, text: JSON.stringify({
        options, argv: process.argv.slice(2),
        ambientPort: process.env.${SERVER_ENV.port},
      }) }] } :
      { skills: [{ uri: 'skill://dbx-slides-test/SKILL.md',
        frontmatter: { name: 'dbx-slides-test', description: 'Test fixture' }, resources: [] }] };
    process.send({ type: 'skills', id: message.id, result });
  }
});
process.on('disconnect', () => server.stop(true));
`,
  );
  const archive = join(dir, 'runtime.tgz');
  await c({ cwd: join(dir, 'source'), gzip: true, file: archive }, ['package']);
  const bytes = await readFile(archive);
  release.sha256 = createHash('sha256').update(bytes).digest('hex');
  const config = { cacheDir: join(dir, 'cache'), release, cwd: dir };
  await installRuntime(config, release, {
    download: async (_release, target) => {
      await writeFile(target, bytes);
    },
    prepare: async (root) => {
      await mkdir(join(root, 'node_modules'));
      await writeFile(join(root, READY_FILE), JSON.stringify({ signature: 'b'.repeat(64) }));
    },
  });
  return config;
}

test('start returns mounted endpoints, skills and an idempotent close handle', async () => {
  const config = await fixture();
  const server = await start({ ...config, options: { port: 0, basePath: '/slides/host/' } });
  try {
    expect(server.mcpPath).toBe('/slides/host/mcp');
    expect(server.mcpUrl.pathname).toBe(server.mcpPath);
    expect(server.editorUrl.pathname).toBe('/slides/host/editor');
    expect((await server.skills()).skills[0]!.frontmatter.name).toBe('dbx-slides-test');
    await expect(server.readSkill('missing')).rejects.toThrow('unavailable');
  } finally {
    await Promise.all([server.close(), server.close()]);
  }
  await server.closed;
  expect(() => process.kill(server.pid, 0)).toThrow();
  await expect(server.skills()).rejects.toThrow('closed');
});

test('options are explicit, local storage is persistent and secrets do not enter argv', async () => {
  const config = await fixture();
  const previous = process.env[SERVER_ENV.port];
  process.env[SERVER_ENV.port] = '99999';
  try {
    const server = await start({
      ...config,
      options: {
        port: 0,
        postgresConnectionEndpoint: 'http://127.0.0.1/connection',
        postgresConnectionBearerToken: 'test-token-value',
      },
    });
    try {
      const read = await server.readSkill('skill://dbx-slides-test/SKILL.md');
      const content = read.contents[0]!;
      if (!('text' in content)) throw new Error('Expected text');
      const received = JSON.parse(content.text);
      expect(received.argv).toEqual([]);
      expect(received.ambientPort).toBeUndefined();
      expect(received.options.postgresConnectionBearerToken).toBe('test-token-value');
      expect(server.options.fileStorageDir).toBeUndefined();
    } finally {
      await server.close();
    }
    const local = await start({ ...config, options: { port: 0 } });
    try {
      expect(local.options.fileStorageDir).toBe(join(config.cwd, '.dbx-slides'));
    } finally {
      await local.close();
    }
  } finally {
    if (previous === undefined) delete process.env[SERVER_ENV.port];
    else process.env[SERVER_ENV.port] = previous;
  }
});

test('startup errors, early exits and non-loopback child addresses reject and clean up', async () => {
  const config = await fixture();
  await expect(start({ ...config, options: { deck: 'error' } })).rejects.toThrow(
    'failed to initialize',
  );
  await expect(start({ ...config, options: { deck: 'exit' } })).rejects.toThrow(
    'exited before readiness',
  );
  await expect(start({ ...config, options: { deck: 'unsafe' } })).rejects.toThrow(
    'invalid loopback',
  );
});

test('an abort signal closes the owned server and invalid options never install', async () => {
  const config = await fixture();
  const controller = new AbortController();
  const server = await start({ ...config, signal: controller.signal, options: { port: 0 } });
  controller.abort();
  await server.closed;
  expect(() => process.kill(server.pid, 0)).toThrow();
  await expect(start({ ...config, options: { port: -1 } })).rejects.toThrow();
});
