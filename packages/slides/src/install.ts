// Install only this application's immutable runtime, not a general binary installer.
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { withLock } from 'loqkit';
import { t, x } from 'tar';
import {
  CHILD_MODULE,
  DEPENDENCY_LOCK,
  INSTALL_MARKER,
  PREPARE_MODULE,
  READY_FILE,
  RELEASE_FILE,
  RUNTIME_CACHE_ENV,
  RuntimeManifestSchema,
  RuntimeReadySchema,
  RuntimeReleaseSchema,
  SERVER_PACKAGE,
  serverArchiveName,
} from './protocol.ts';
import type { RuntimeRelease } from './protocol.ts';
import { requireBunVersion } from './runtime.ts';

export type InitOptions = {
  cacheDir?: string;
  signal?: AbortSignal;
  /** Defaults to the descriptor shipped with this exact npm version. */
  release?: RuntimeRelease;
};
export type Installation = {
  root: string;
  entrypoint: string;
  release: RuntimeRelease;
};

async function safeFile(root: string, path: string): Promise<void> {
  const resolvedRoot = await realpath(root);
  const file = join(root, path);
  const canonical = await realpath(file);
  const rel = relative(resolvedRoot, canonical);
  if (rel.startsWith(`..${sep}`) || rel === '..' || canonical !== join(resolvedRoot, path))
    throw new Error('Runtime path escapes its installation or is a symlink');
  if (!(await lstat(file)).isFile()) throw new Error('Runtime file is missing');
}

/** A completed cache is reused offline; malformed existing entries fail closed. */
export async function inspectInstallation(
  root: string,
  release: RuntimeRelease,
  marker = true,
): Promise<Installation | undefined> {
  try {
    await lstat(root);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
  if ((await lstat(root)).isSymbolicLink()) throw new Error('Runtime cache cannot be a symlink');
  for (const path of [RELEASE_FILE, PREPARE_MODULE, CHILD_MODULE, 'package.json', DEPENDENCY_LOCK])
    await safeFile(root, path);
  const manifest = RuntimeManifestSchema.parse(
    JSON.parse(await readFile(join(root, RELEASE_FILE), 'utf8')),
  );
  if (
    manifest.version !== release.version ||
    manifest.revision !== release.revision ||
    manifest.runtime.minimumVersion !== release.minimumBunVersion
  )
    throw new Error('Runtime manifest does not match the pinned release');
  if (marker) {
    await safeFile(root, INSTALL_MARKER);
    await safeFile(root, READY_FILE);
    const installed: unknown = JSON.parse(await readFile(join(root, INSTALL_MARKER), 'utf8'));
    if (JSON.stringify(installed) !== JSON.stringify(release))
      throw new Error('Runtime cache does not match this package');
    RuntimeReadySchema.parse(JSON.parse(await readFile(join(root, READY_FILE), 'utf8')));
    const modules = await lstat(join(root, 'node_modules'));
    if (!modules.isDirectory() || modules.isSymbolicLink())
      throw new Error('Runtime dependencies are missing');
  }
  return { root, entrypoint: join(root, CHILD_MODULE), release };
}

/** Tests can replace transport/preparation without weakening public release URL policy. */
export type InstallIO = {
  download: (release: RuntimeRelease, destination: string, signal?: AbortSignal) => Promise<void>;
  prepare: (root: string, signal?: AbortSignal) => Promise<void>;
};

const productionIO: InstallIO = {
  async download(release, destination, signal) {
    const url = `https://github.com/${release.repository}/releases/download/v${release.version}/${serverArchiveName(release.version)}`;
    const response = await fetch(url, { signal });
    if (!response.ok || !response.body)
      throw new Error(`Runtime download failed (${response.status})`);
    await Bun.write(destination, response);
  },
  async prepare(root, signal) {
    const child = Bun.spawn([process.execPath, join(root, PREPARE_MODULE)], {
      cwd: root,
      stdout: 'ignore',
      stderr: 'ignore',
    });
    const abort = () => child.kill();
    signal?.addEventListener('abort', abort, { once: true });
    try {
      signal?.throwIfAborted();
      if ((await child.exited) !== 0) throw new Error('Runtime dependency preparation failed');
      signal?.throwIfAborted();
    } finally {
      signal?.removeEventListener('abort', abort);
    }
  },
};

export async function installRuntime(
  options: InitOptions,
  pinned: RuntimeRelease,
  io: InstallIO = productionIO,
): Promise<Installation> {
  const release = RuntimeReleaseSchema.parse(options.release ?? pinned);
  requireBunVersion(Bun.version, release.minimumBunVersion);
  options.signal?.throwIfAborted();
  const cache = resolve(
    options.cacheDir ?? process.env[RUNTIME_CACHE_ENV] ?? join(homedir(), '.dbx-tools', 'slides'),
  );
  const identity = createHash('sha256')
    .update(
      JSON.stringify({
        release,
        platform: process.platform,
        arch: process.arch,
        bun: Bun.version,
      }),
    )
    .digest('hex');
  const root = join(cache, identity);
  await withLock(
    { root },
    async () => {
      await mkdir(dirname(root), { recursive: true });
      const staging = await mkdtemp(join(dirname(root), '.install-'));
      try {
        const archive = join(staging, 'runtime.tgz');
        await io.download(release, archive, options.signal);
        const hash = createHash('sha256');
        for await (const chunk of Bun.file(archive).stream()) hash.update(chunk);
        if (hash.digest('hex') !== release.sha256) throw new Error('Runtime checksum mismatch');
        const candidate = join(staging, 'package');
        await mkdir(candidate);
        let total = 0;
        let archiveError: Error | undefined;
        const paths = new Set<string>();
        await t({
          file: archive,
          strict: true,
          onReadEntry(entry) {
            const path = entry.path.replace(/\/$/, '');
            if (
              (path !== 'package' && !path.startsWith('package/')) ||
              path.includes('\\') ||
              path.split('/').some((part) => part === '..' || part === '.') ||
              !['File', 'Directory', 'OldFile'].includes(entry.type) ||
              paths.has(path)
            )
              archiveError = new Error('Unsafe runtime archive entry');
            paths.add(path);
            total += entry.size;
            if (total > 256 * 1024 * 1024 || paths.size > 10_000)
              archiveError = new Error('Runtime archive exceeds limits');
          },
        });
        if (archiveError) throw archiveError;
        await x({ file: archive, cwd: candidate, strip: 1, strict: true, preservePaths: false });
        if (!(await inspectInstallation(candidate, release, false)))
          throw new Error('Missing runtime');
        await io.prepare(candidate, options.signal);
        options.signal?.throwIfAborted();
        await writeFile(join(candidate, INSTALL_MARKER), JSON.stringify(release));
        await inspectInstallation(candidate, release);
        await rename(candidate, root);
      } finally {
        await rm(staging, { recursive: true, force: true });
      }
    },
    {
      namespace: SERVER_PACKAGE,
      key: root,
      lockDirectory: join(cache, '.locks'),
      // Portable file locks are the same in every process, whether native flock is installed or not.
      scope: { flock: false, poll: true },
      signal: options.signal,
      predicate: async () => !(await inspectInstallation(root, release)),
    },
  );
  options.signal?.throwIfAborted();
  const result = await inspectInstallation(root, release);
  if (!result) throw new Error('Runtime installation did not complete');
  return result;
}
