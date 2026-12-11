import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { SKILLS_REPOSITORY } from '../packages/mcp/src/skills.ts';
import { requireBunVersion, RUNTIME_LOCKFILE, RUNTIME_READY_FILE } from './prepare-runtime.ts';
import { releaseStep, runReleaseCommand } from './release-progress.ts';

/** JavaScript/resources only. Native dependencies are selected during runtime preparation. */
export function archiveName(tag: string): string {
  if (!/^v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(tag)) {
    throw new Error('Expected a v-prefixed semantic-version tag');
  }
  return `dbx-slides-${tag.slice(1)}-bun.tar.gz`;
}

/** Exclude host metadata, including AppleDouble files hidden by macOS tar listings. */
export function createApplicationArchive(directory: string, archive: string): void {
  const result = Bun.spawnSync(
    [
      'tar',
      '--no-xattrs',
      ...(process.platform === 'darwin' ? ['--no-mac-metadata'] : []),
      '-czf',
      archive,
      '-C',
      directory,
      'dbx-slides',
    ],
    { env: { ...process.env, COPYFILE_DISABLE: '1' }, stderr: 'inherit' },
  );
  if (result.exitCode !== 0) throw new Error('Could not create application archive');
}

function output(command: string[]): string {
  const result = Bun.spawnSync(command, { stderr: 'inherit' });
  if (result.exitCode !== 0) throw new Error(`${command[0]} failed (${result.exitCode})`);
  return result.stdout.toString().trim();
}

type ReleaseAsset = { id: number; name: string };

export async function findRelease(
  tag: string,
  list: () => unknown,
  wait: () => Promise<unknown>,
  requireDraft = true,
): Promise<Record<string, unknown>> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const releases = await list();
    if (!Array.isArray(releases)) throw new Error('Invalid GitHub release list');
    const release = releases.find(
      (entry): entry is Record<string, unknown> =>
        typeof entry === 'object' && entry !== null && entry.tag_name === tag,
    );
    if (release) {
      if (requireDraft && release.draft !== true)
        throw new Error('Published releases are immutable');
      return release;
    }
    // A freshly created draft can take a moment to appear in GitHub's release list.
    if (attempt < 5) await wait();
  }
  throw new Error(`Expected an existing ${requireDraft ? 'draft ' : ''}release`);
}

async function releaseMetadata(
  repo: string,
  tag: string,
  requireDraft: boolean,
): Promise<{ id: number; assets: ReleaseAsset[] }> {
  const release = await findRelease(
    tag,
    async () =>
      JSON.parse(
        await runReleaseCommand(
          `Read GitHub release metadata for ${tag}`,
          ['gh', 'api', `repos/${repo}/releases?per_page=100`],
          { capture: true },
        ),
      ),
    () => {
      console.error(`[release] Waiting for GitHub to list draft ${tag}; retrying in 2s`);
      return Bun.sleep(2_000);
    },
    requireDraft,
  );
  if (typeof release.id !== 'number' || !Array.isArray(release.assets)) {
    throw new Error('Invalid draft release');
  }
  const assets = release.assets.map((asset: unknown) => {
    if (
      typeof asset !== 'object' ||
      asset === null ||
      !('id' in asset) ||
      typeof asset.id !== 'number' ||
      !('name' in asset) ||
      typeof asset.name !== 'string'
    ) {
      throw new Error('Invalid release asset');
    }
    return { id: asset.id, name: asset.name };
  });
  return { id: release.id, assets };
}

async function downloadAsset(repo: string, asset: ReleaseAsset, directory: string): Promise<void> {
  await releaseStep(`Download ${asset.name} from GitHub`, async () => {
    const child = Bun.spawn(
      [
        'gh',
        'api',
        '-H',
        'Accept: application/octet-stream',
        `repos/${repo}/releases/assets/${asset.id}`,
      ],
      { stderr: 'inherit', stdout: Bun.file(join(directory, asset.name)) },
    );
    if ((await child.exited) !== 0) throw new Error(`Could not download ${asset.name}`);
  });
}

export async function verifyArchive(
  directory: string,
  tag: string,
  revision: string,
): Promise<void> {
  const name = archiveName(tag);
  const archive = join(directory, name);
  const checksum = (await Bun.file(`${archive}.sha256`).text()).trim();
  const match = /^([a-f0-9]{64}) {2}([^/\r\n]+)$/.exec(checksum);
  if (!match || match[2] !== name) throw new Error('Invalid archive checksum file');
  const hash = new Bun.CryptoHasher('sha256');
  for await (const chunk of Bun.file(archive).stream()) hash.update(chunk);
  if (hash.digest('hex') !== match[1]) throw new Error('Archive checksum mismatch');
  // Keep the release verifier dependency-free so CI can inspect assets without an install.
  const manifest: unknown = JSON.parse(output(['tar', '-xOf', archive, 'dbx-slides/release.json']));
  const expected = {
    formatVersion: 2,
    name: 'dbx-slides',
    version: tag.slice(1),
    revision,
  };
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !Object.entries(expected).every(
      ([key, value]) => (manifest as Record<string, unknown>)[key] === value,
    )
  )
    throw new Error('Archive manifest does not match the release target');
  const record = manifest as Record<string, unknown>;
  const entrypoints = record.entrypoints as Record<string, unknown> | undefined;
  const skillPin = entrypoints?.skills as Record<string, unknown> | undefined;
  if (skillPin?.repository !== SKILLS_REPOSITORY || skillPin.commit !== revision)
    throw new Error('Archive skills must be pinned to the release build commit');
  const runtime = record.runtime as Record<string, unknown> | undefined;
  if (
    runtime?.name !== 'bun' ||
    typeof runtime.minimumVersion !== 'string' ||
    runtime.dependencies !== 'package.json' ||
    runtime.lockfile !== RUNTIME_LOCKFILE ||
    runtime.prepare !== 'prepare.mjs' ||
    runtime.ready !== RUNTIME_READY_FILE
  )
    throw new Error('Archive has an incompatible runtime preparation contract');
  requireBunVersion(Bun.version, runtime.minimumVersion);
  const entries = output(['tar', '-tzf', archive])
    .split('\n')
    .map((path) => path.replace(/\/$/, ''));
  if (
    entries.some(
      (path) =>
        (!path.startsWith('dbx-slides/') && path !== 'dbx-slides') ||
        path.split('/').includes('..') ||
        path.split('/').includes('node_modules') ||
        path.endsWith(`/${RUNTIME_READY_FILE}`) ||
        path.startsWith('dbx-slides/skills/') ||
        /\.(?:node|dylib|so|dll)$/.test(path),
    )
  )
    throw new Error('Application archive contains unsafe paths or installed native dependencies');
  for (const required of [
    'package.json',
    RUNTIME_LOCKFILE,
    'prepare.mjs',
    'apps/server/run.mjs',
    'apps/server/dist/main.mjs',
    'apps/cli/run.mjs',
    'apps/cli/dist/main.mjs',
    'bin/dbx-slides',
    'bin/dbx-slides-server',
    'resources/viewer/editor.js',
    'resources/viewer/editor.css',
    'resources/viewer/runtime.js',
    'resources/viewer/brand.css',
  ]) {
    if (!entries.includes(`dbx-slides/${required}`))
      throw new Error(`Missing prebuilt application file ${required}`);
  }
}

export function hasApplicationAsset(names: string[], tag: string): boolean {
  const name = archiveName(tag);
  const hasArchive = names.includes(name);
  const hasChecksum = names.includes(`${name}.sha256`);
  if (hasArchive !== hasChecksum) throw new Error(`Incomplete prebuilt asset pair: ${name}`);
  return hasArchive;
}

/** Missing pairs may be built; partial, corrupt or incompatible local pairs must not be replaced. */
export async function reuseLocalArchive(
  directory: string,
  tag: string,
  revision: string,
): Promise<boolean> {
  const archive = join(directory, archiveName(tag));
  if (!(await Bun.file(archive).exists()) && !(await Bun.file(`${archive}.sha256`).exists()))
    return false;
  try {
    await verifyArchive(directory, tag, revision);
  } catch (error) {
    throw new Error(
      `Invalid local asset ${archive}; remove the local archive/checksum pair to rebuild from ${tag}`,
      { cause: error },
    );
  }
  return true;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      tag: { type: 'string' },
      revision: { type: 'string' },
      dir: { type: 'string', default: 'release-out' },
      repo: { type: 'string', default: 'reggie-db/dbx-slides' },
      upload: { type: 'boolean' },
      'allow-published': { type: 'boolean' },
    },
    strict: true,
  });
  const tag = values.tag;
  if (!tag) throw new Error('--tag is required');
  if (values.upload && values['allow-published'])
    throw new Error('--allow-published is read-only and cannot be combined with --upload');
  // Validate before passing the tag to GitHub or using it in a filename.
  archiveName(tag);
  const revision = values.revision ?? output(['git', 'rev-parse', `refs/tags/${tag}^{commit}`]);
  const directory = resolve(values.dir);
  mkdirSync(directory, { recursive: true });
  const release = await releaseMetadata(values.repo, tag, !values['allow-published']);
  if (values.upload) {
    const name = archiveName(tag);
    await releaseStep('Verify application archive before upload', () =>
      verifyArchive(directory, tag, revision),
    );
    const size = (Bun.file(join(directory, name)).size / 1024 / 1024).toFixed(1);
    await runReleaseCommand(`Upload ${name} (${size} MiB) and checksum to GitHub draft ${tag}`, [
      'gh',
      'release',
      'upload',
      tag,
      '--repo',
      values.repo,
      join(directory, name),
      join(directory, `${name}.sha256`),
    ]);
    console.log(`Uploaded verified ${name}`);
    return;
  }
  const name = archiveName(tag);
  if (
    !hasApplicationAsset(
      release.assets.map((asset) => asset.name),
      tag,
    )
  ) {
    throw new Error(
      `Missing prebuilt ${name}; run bun run release:bundle -- --tag ${tag}, then resume the release. GitHub never builds missing application assets.`,
    );
  }
  for (const assetName of [name, `${name}.sha256`]) {
    const asset = release.assets.find((candidate) => candidate.name === assetName);
    if (!asset) throw new Error(`Missing release asset ${assetName}`);
    await downloadAsset(values.repo, asset, directory);
  }
  await releaseStep('Verify downloaded application archive', () =>
    verifyArchive(directory, tag, revision),
  );
  console.log(`Verified prebuilt ${name}`);
}

if (import.meta.main) await main();
