import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { archiveName, missingTargets, RELEASE_TARGETS, verifyArchive } from './release-assets.ts';

const tag = 'v2026.12.8-dbx.7';
const revision = 'a'.repeat(40);

test('only missing platforms enter the runner matrix; partial uploads fail closed', () => {
  expect(missingTargets([], tag)).toEqual([...RELEASE_TARGETS]);
  const name = archiveName(tag, 'darwin', 'arm64');
  expect(missingTargets([name, `${name}.sha256`], tag)).toEqual([RELEASE_TARGETS[0]]);
  expect(() => missingTargets([name], tag)).toThrow('Incomplete');
  expect(() => missingTargets([`${name}.sha256`], tag)).toThrow('Incomplete');
  const names = RELEASE_TARGETS.flatMap((t) => {
    const archive = archiveName(tag, t.platform, t.architecture);
    return [archive, `${archive}.sha256`];
  });
  expect(missingTargets(names, tag)).toEqual([]);
  expect(() => archiveName('../tag', 'darwin', 'arm64')).toThrow();
});

test('prebuilt archives require checksum, version, revision, platform and architecture match', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'dbx-slides-assets-test-'));
  try {
    const manifest = {
      formatVersion: 1,
      name: 'dbx-slides',
      version: tag.slice(1),
      revision,
      platform: 'darwin',
      architecture: 'arm64',
    };
    mkdirSync(join(directory, 'dbx-slides'));
    const name = archiveName(tag, 'darwin', 'arm64');
    const archive = join(directory, name);
    const pack = async (value: typeof manifest) => {
      writeFileSync(join(directory, 'dbx-slides/release.json'), JSON.stringify(value));
      const result = Bun.spawnSync(['tar', '-czf', archive, '-C', directory, 'dbx-slides']);
      expect(result.exitCode).toBe(0);
      const hash = createHash('sha256')
        .update(Buffer.from(await Bun.file(archive).arrayBuffer()))
        .digest('hex');
      writeFileSync(`${archive}.sha256`, `${hash}  ${name}\n`);
    };
    await pack(manifest);
    await verifyArchive(directory, tag, revision, 'darwin', 'arm64');
    for (const changed of [
      { revision: 'b'.repeat(40) },
      { version: '2026.12.8-dbx.6' },
      { platform: 'linux' },
      { architecture: 'x64' },
    ]) {
      await pack({ ...manifest, ...changed });
      await expect(verifyArchive(directory, tag, revision, 'darwin', 'arm64')).rejects.toThrow(
        'manifest',
      );
    }
    await pack(manifest);
    writeFileSync(archive, 'corrupted');
    await expect(verifyArchive(directory, tag, revision, 'darwin', 'arm64')).rejects.toThrow(
      'checksum',
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
