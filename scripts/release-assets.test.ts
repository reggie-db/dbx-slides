import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { SKILLS_REPOSITORY } from '../packages/mcp/src/skills.ts';
import { RUNTIME_LOCKFILE } from './prepare-runtime.ts';
import {
  archiveName,
  createApplicationArchive,
  findRelease,
  hasApplicationAsset,
  reuseLocalArchive,
  verifyArchive,
} from './release-assets.ts';

const tag = 'v2026.12.8-dbx.12';
const revision = 'a'.repeat(40);

test('application archives omit host extended attributes and hidden AppleDouble entries', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dbx-slides-archive-metadata-'));
  try {
    const root = join(directory, 'dbx-slides');
    mkdirSync(root);
    const file = join(root, 'resource.txt');
    writeFileSync(file, 'resource');
    if (process.platform === 'darwin') {
      for (const path of [root, file]) {
        const result = Bun.spawnSync(['xattr', '-w', 'com.dbx-slides.test', 'host-only', path]);
        expect(result.exitCode).toBe(0);
      }
    }
    const archive = join(directory, 'application.tar.gz');
    createApplicationArchive(directory, archive);
    // Inspect physical bytes: macOS tar silently hides AppleDouble members when listing.
    const contents = gunzipSync(readFileSync(archive));
    expect(contents.includes(Buffer.from('resource.txt'))).toBe(true);
    for (const metadata of ['._dbx-slides', '._resource.txt', 'LIBARCHIVE.xattr', 'host-only']) {
      expect(contents.includes(Buffer.from(metadata))).toBe(false);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('draft visibility retries are bounded, published releases are immutable', async () => {
  let calls = 0;
  let waits = 0;
  const wait = async () => {
    waits += 1;
  };
  const draft = { tag_name: tag, draft: true, id: 1, assets: [] };
  expect(await findRelease(tag, async () => (++calls === 1 ? [] : [draft]), wait)).toEqual(draft);
  expect(calls).toBe(2);
  expect(waits).toBe(1);
  calls = 0;
  waits = 0;
  await expect(
    findRelease(
      tag,
      () => {
        calls += 1;
        return [];
      },
      wait,
    ),
  ).rejects.toThrow('existing draft');
  expect(calls).toBe(6);
  expect(waits).toBe(5);
  await expect(findRelease(tag, () => [{ ...draft, draft: false }], wait)).rejects.toThrow(
    'immutable',
  );
});

test('explicit read-only verification accepts published releases without changing them', async () => {
  const published = Object.freeze({ tag_name: tag, draft: false, id: 1, assets: [] });
  expect(
    await findRelease(
      tag,
      () => [published],
      async () => undefined,
      false,
    ),
  ).toBe(published);
  const upload = Bun.spawnSync(
    ['bun', 'scripts/release-assets.ts', '--tag', tag, '--upload', '--allow-published'],
    { stdout: 'pipe', stderr: 'pipe' },
  );
  expect(upload.exitCode).not.toBe(0);
  expect(upload.stderr.toString()).toContain('read-only');
});

test('one verified application asset replaces the platform matrix', () => {
  const name = archiveName(tag);
  expect(name).toBe('dbx-slides-2026.12.8-dbx.12-bun.tar.gz');
  expect(hasApplicationAsset([], tag)).toBe(false);
  expect(hasApplicationAsset([name, `${name}.sha256`], tag)).toBe(true);
  expect(() => hasApplicationAsset([name], tag)).toThrow('Incomplete');
  expect(() => hasApplicationAsset([`${name}.sha256`], tag)).toThrow('Incomplete');
  expect(() => archiveName('../tag')).toThrow();
});

test('prebuilt application requires checksum, identity, runtime assets and no native binaries', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'dbx-slides-assets-test-'));
  try {
    expect(await reuseLocalArchive(directory, tag, revision)).toBe(false);
    const root = join(directory, 'dbx-slides');
    const manifest = {
      formatVersion: 2,
      name: 'dbx-slides',
      version: tag.slice(1),
      revision,
      entrypoints: { skills: { repository: SKILLS_REPOSITORY, commit: revision } },
      runtime: {
        name: 'bun',
        minimumVersion: Bun.version,
        dependencies: 'package.json',
        lockfile: RUNTIME_LOCKFILE,
        prepare: 'prepare.mjs',
        ready: '.runtime-ready.json',
      },
    };
    const required = [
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
    ];
    for (const file of ['release.json', ...required]) {
      mkdirSync(join(root, file, '..'), { recursive: true });
      writeFileSync(join(root, file), file);
    }
    const name = archiveName(tag);
    const archive = join(directory, name);
    const pack = async (value: typeof manifest) => {
      writeFileSync(join(root, 'release.json'), JSON.stringify(value));
      const result = Bun.spawnSync(['tar', '-czf', archive, '-C', directory, 'dbx-slides']);
      expect(result.exitCode).toBe(0);
      const hash = createHash('sha256')
        .update(Buffer.from(await Bun.file(archive).arrayBuffer()))
        .digest('hex');
      writeFileSync(`${archive}.sha256`, `${hash}  ${name}\n`);
    };
    await pack(manifest);
    await verifyArchive(directory, tag, revision);
    expect(await reuseLocalArchive(directory, tag, revision)).toBe(true);
    for (const changed of [
      { revision: 'b'.repeat(40) },
      { version: '2026.12.8-dbx.11' },
      { entrypoints: { skills: { repository: SKILLS_REPOSITORY, commit: 'b'.repeat(40) } } },
      { runtime: { ...manifest.runtime, minimumVersion: '999.0.0' } },
    ]) {
      await pack({ ...manifest, ...changed });
      await expect(verifyArchive(directory, tag, revision)).rejects.toThrow();
    }
    await pack(manifest);
    mkdirSync(join(root, 'skills/copied'), { recursive: true });
    writeFileSync(join(root, 'skills/copied/SKILL.md'), 'duplicate');
    await pack(manifest);
    await expect(verifyArchive(directory, tag, revision)).rejects.toThrow('unsafe paths');
    rmSync(join(root, 'skills'), { recursive: true });
    mkdirSync(join(root, 'node_modules/sharp'), { recursive: true });
    writeFileSync(join(root, 'node_modules/sharp/sharp.node'), 'native');
    await pack(manifest);
    await expect(verifyArchive(directory, tag, revision)).rejects.toThrow('unsafe paths');
    rmSync(join(root, 'node_modules'), { recursive: true });
    await pack(manifest);
    writeFileSync(archive, 'corrupted');
    await expect(verifyArchive(directory, tag, revision)).rejects.toThrow('checksum');
    await expect(reuseLocalArchive(directory, tag, revision)).rejects.toThrow('remove the local');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
