import { appendFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

export const RELEASE_TARGETS = [
  { os: 'ubuntu-latest', platform: 'linux', architecture: 'x64' },
  { os: 'macos-latest', platform: 'darwin', architecture: 'arm64' },
] as const;

export function archiveName(tag: string, platform: string, architecture: string): string {
  if (!/^v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(tag)) {
    throw new Error('Expected a v-prefixed semantic-version tag');
  }
  if (!RELEASE_TARGETS.some((t) => t.platform === platform && t.architecture === architecture)) {
    throw new Error('Unsupported release platform or architecture');
  }
  return `dbx-slides-${tag.slice(1)}-${platform}-${architecture}.tar.gz`;
}

function output(command: string[]): string {
  const result = Bun.spawnSync(command, { stderr: 'inherit' });
  if (result.exitCode !== 0) throw new Error(`${command[0]} failed (${result.exitCode})`);
  return result.stdout.toString().trim();
}

type ReleaseAsset = { id: number; name: string };

export async function findDraftRelease(
  tag: string,
  list: () => unknown,
  wait: () => Promise<unknown>,
): Promise<Record<string, unknown>> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const releases = list();
    if (!Array.isArray(releases)) throw new Error('Invalid GitHub release list');
    const release = releases.find(
      (entry): entry is Record<string, unknown> =>
        typeof entry === 'object' && entry !== null && entry.tag_name === tag,
    );
    if (release) {
      if (release.draft !== true) throw new Error('Published releases are immutable');
      return release;
    }
    // A freshly created draft can take a moment to appear in GitHub's release list.
    if (attempt < 5) await wait();
  }
  throw new Error('Expected an existing draft release');
}

async function draftRelease(
  repo: string,
  tag: string,
): Promise<{ id: number; assets: ReleaseAsset[] }> {
  const release = await findDraftRelease(
    tag,
    () => JSON.parse(output(['gh', 'api', `repos/${repo}/releases?per_page=100`])),
    () => Bun.sleep(2_000),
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

function downloadAsset(repo: string, asset: ReleaseAsset, directory: string): void {
  const result = Bun.spawnSync(
    [
      'gh',
      'api',
      '-H',
      'Accept: application/octet-stream',
      `repos/${repo}/releases/assets/${asset.id}`,
    ],
    { stderr: 'inherit', stdout: Bun.file(join(directory, asset.name)) },
  );
  if (result.exitCode !== 0) throw new Error(`Could not download ${asset.name}`);
}

export async function verifyArchive(
  directory: string,
  tag: string,
  revision: string,
  platform: string,
  architecture: string,
): Promise<void> {
  const name = archiveName(tag, platform, architecture);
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
    formatVersion: 1,
    name: 'dbx-slides',
    version: tag.slice(1),
    revision,
    platform,
    architecture,
  };
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !Object.entries(expected).every(
      ([key, value]) => (manifest as Record<string, unknown>)[key] === value,
    )
  )
    throw new Error('Archive manifest does not match the release target');
}

export function missingTargets(names: string[], tag: string) {
  return RELEASE_TARGETS.filter((target) => {
    const name = archiveName(tag, target.platform, target.architecture);
    const hasArchive = names.includes(name);
    const hasChecksum = names.includes(`${name}.sha256`);
    if (hasArchive !== hasChecksum) throw new Error(`Incomplete prebuilt asset pair: ${name}`);
    return !hasArchive;
  });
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
      'require-all': { type: 'boolean' },
      platform: { type: 'string' },
      architecture: { type: 'string' },
    },
    strict: true,
  });
  const tag = values.tag;
  if (!tag) throw new Error('--tag is required');
  // Validate before passing the tag to GitHub or using it in a filename.
  archiveName(tag, 'darwin', 'arm64');
  const revision = values.revision ?? output(['git', 'rev-parse', `refs/tags/${tag}^{commit}`]);
  const directory = resolve(values.dir);
  mkdirSync(directory, { recursive: true });
  const release = await draftRelease(values.repo, tag);
  if (values.upload) {
    const platform = values.platform ?? process.platform;
    const architecture = values.architecture ?? process.arch;
    const name = archiveName(tag, platform, architecture);
    await verifyArchive(directory, tag, revision, platform, architecture);
    output([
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
  const names = release.assets.map((asset) => asset.name);
  const missing = missingTargets(names, tag);
  for (const target of RELEASE_TARGETS.filter((t) => !missing.includes(t))) {
    const name = archiveName(tag, target.platform, target.architecture);
    for (const assetName of [name, `${name}.sha256`]) {
      const asset = release.assets.find((candidate) => candidate.name === assetName);
      if (!asset) throw new Error(`Missing release asset ${assetName}`);
      downloadAsset(values.repo, asset, directory);
    }
    await verifyArchive(directory, tag, revision, target.platform, target.architecture);
    console.log(`Verified prebuilt ${name}`);
  }
  if (values['require-all'] && missing.length > 0) {
    throw new Error('Cannot publish: release archives are missing');
  }
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `matrix=${JSON.stringify({ include: missing })}\nhas_builds=${missing.length > 0}\n`,
    );
  }
  console.log(
    `Missing targets: ${missing.map((t) => `${t.platform}-${t.architecture}`).join(', ') || 'none'}`,
  );
}

if (import.meta.main) await main();
