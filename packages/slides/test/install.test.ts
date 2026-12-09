import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { c } from 'tar';
import { installRuntime } from '../src/install.ts';
import type { InstallIO } from '../src/install.ts';
import {
  CHILD_MODULE,
  DEPENDENCY_LOCK,
  INSTALL_MARKER,
  PREPARE_MODULE,
  READY_FILE,
  RELEASE_FILE,
  RUNTIME_CACHE_ENV,
  SERVER_PACKAGE,
} from '../src/protocol.ts';
import type { RuntimeRelease } from '../src/protocol.ts';

const scratch: string[] = [];
afterEach(async () => {
  await Promise.all(scratch.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});
async function fixture(link = false) {
  const dir = await mkdtemp(join(tmpdir(), 'slides-install-test-'));
  scratch.push(dir);
  const source = join(dir, 'source', 'package');
  await mkdir(join(source, 'apps/server'), { recursive: true });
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
  for (const file of [PREPARE_MODULE, CHILD_MODULE, 'package.json', DEPENDENCY_LOCK])
    await writeFile(join(source, file), '');
  if (link) await symlink('/tmp/escape', join(source, 'linked'));
  const archive = join(dir, 'runtime.tgz');
  await c({ cwd: join(dir, 'source'), gzip: true, file: archive }, ['package']);
  const bytes = await readFile(archive);
  release.sha256 = createHash('sha256').update(bytes).digest('hex');
  let downloads = 0;
  let preparations = 0;
  const io: InstallIO = {
    async download(_release, target) {
      downloads++;
      await writeFile(target, bytes);
    },
    async prepare(root) {
      preparations++;
      await mkdir(join(root, 'node_modules'));
      await writeFile(join(root, READY_FILE), JSON.stringify({ signature: 'b'.repeat(64) }));
    },
  };
  const options = { cacheDir: join(dir, 'cache') };
  return {
    dir,
    release,
    io,
    options,
    downloads: () => downloads,
    preparations: () => preparations,
  };
}

test('check-lock-check installs once across concurrent callers and reuses the cache offline', async () => {
  const f = await fixture();
  const installs = await Promise.all(
    Array.from({ length: 4 }, () => installRuntime(f.options, f.release, f.io)),
  );
  expect(new Set(installs.map((entry) => entry.root)).size).toBe(1);
  expect(f.downloads()).toBe(1);
  expect(f.preparations()).toBe(1);
  await installRuntime(f.options, f.release, {
    download: () => {
      throw new Error('offline');
    },
    prepare: () => {
      throw new Error('offline');
    },
  });
  expect(JSON.parse(await readFile(join(installs[0]!.root, INSTALL_MARKER), 'utf8'))).toEqual(
    f.release,
  );
});

test('checksum failure never publishes an installation and retry succeeds', async () => {
  const f = await fixture();
  await expect(
    installRuntime(f.options, f.release, {
      ...f.io,
      async download(_release, path) {
        await writeFile(path, 'corrupt');
      },
    }),
  ).rejects.toThrow('checksum');
  await installRuntime(f.options, f.release, f.io);
  expect(f.preparations()).toBe(1);
});

test('preparation failure is retryable without a completed cache', async () => {
  const f = await fixture();
  await expect(
    installRuntime(f.options, f.release, {
      ...f.io,
      prepare: () => {
        throw new Error('failed preparation');
      },
    }),
  ).rejects.toThrow('failed preparation');
  await installRuntime(f.options, f.release, f.io);
  expect(f.downloads()).toBe(2);
});

test('a tampered cache fails closed without downloading over it', async () => {
  const f = await fixture();
  const installed = await installRuntime(f.options, f.release, f.io);
  await writeFile(join(installed.root, INSTALL_MARKER), '{}');
  await expect(installRuntime(f.options, f.release, f.io)).rejects.toThrow('does not match');
  expect(f.downloads()).toBe(1);
});

test('aborted installations never start a download', async () => {
  const f = await fixture();
  await expect(
    installRuntime({ ...f.options, signal: AbortSignal.abort() }, f.release, f.io),
  ).rejects.toThrow();
  expect(f.downloads()).toBe(0);
});

test('the isolated cache uses an identity hash and honors explicit then environment roots', async () => {
  const f = await fixture();
  const previous = process.env[RUNTIME_CACHE_ENV];
  const environmentCache = join(f.dir, 'environment-cache');
  process.env[RUNTIME_CACHE_ENV] = environmentCache;
  try {
    const installed = await installRuntime({}, f.release, f.io);
    expect(installed.root).toMatch(new RegExp(`^${environmentCache}/[a-f0-9]{64}$`));
    const explicit = await installRuntime(f.options, f.release, f.io);
    expect(explicit.root).toBe(join(f.options.cacheDir, installed.root.split('/').at(-1)!));
    expect(f.downloads()).toBe(2);
  } finally {
    if (previous === undefined) delete process.env[RUNTIME_CACHE_ENV];
    else process.env[RUNTIME_CACHE_ENV] = previous;
  }
});

test('runtime archives cannot contain symlinks', async () => {
  const f = await fixture(true);
  await expect(installRuntime(f.options, f.release, f.io)).rejects.toThrow('Unsafe');
  expect(f.preparations()).toBe(0);
});

test('independent Bun processes share the same installation lock', async () => {
  const f = await fixture();
  const worker = join(f.dir, 'worker.ts');
  await writeFile(
    worker,
    `
import { copyFile, appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { installRuntime } from ${JSON.stringify(new URL('../src/install.ts', import.meta.url).href)};
const release = ${JSON.stringify(f.release)};
const result = await installRuntime(${JSON.stringify(f.options)}, release, {
  async download(_release, destination) {
    await appendFile(${JSON.stringify(join(f.dir, 'downloads'))}, 'download\\n');
    await copyFile(${JSON.stringify(join(f.dir, 'runtime.tgz'))}, destination);
  },
  async prepare(root) {
    await mkdir(join(root, 'node_modules'));
    await writeFile(join(root, ${JSON.stringify(READY_FILE)}),
      JSON.stringify({ signature: 'b'.repeat(64) }));
  },
});
console.log(result.root);
`,
  );
  const results = await Promise.all(
    Array.from({ length: 4 }, async () => {
      const child = Bun.spawn([process.execPath, worker], { stdout: 'pipe', stderr: 'pipe' });
      const [stdout, stderr, status] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      expect(status, stderr).toBe(0);
      return stdout.trim();
    }),
  );
  expect(new Set(results).size).toBe(1);
  expect(await readFile(join(f.dir, 'downloads'), 'utf8')).toBe('download\n');
});

test('archives with parent traversal or duplicate entries are rejected before preparation', async () => {
  for (const prefix of ['package/../', 'package/']) {
    const f = await fixture();
    const archive = join(f.dir, 'unsafe.tgz');
    await c(
      { cwd: join(f.dir, 'source'), gzip: true, file: archive, prefix },
      prefix.includes('..') ? ['package'] : ['package', 'package'],
    );
    const bytes = await readFile(archive);
    f.release.sha256 = createHash('sha256').update(bytes).digest('hex');
    await expect(
      installRuntime(f.options, f.release, {
        ...f.io,
        download: async (_release, destination) => {
          await writeFile(destination, bytes);
        },
      }),
    ).rejects.toThrow('Unsafe');
    expect(f.preparations()).toBe(0);
  }
});
