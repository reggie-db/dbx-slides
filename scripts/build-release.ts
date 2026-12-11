#!/usr/bin/env bun

import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import {
  archiveName,
  createApplicationArchive,
  reuseLocalArchive,
  verifyArchive,
} from './release-assets.ts';
import { slidesArtifactNames, verifySlidesArtifacts } from './slides-artifacts.ts';
import { clientArchiveName, serverArchiveName } from '../packages/slides/src/protocol.ts';
import { releaseStep, runReleaseCommand } from './release-progress.ts';

const root = resolve(import.meta.dir, '..');
const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: { out: { type: 'string' }, tag: { type: 'string' } },
  strict: true,
});
const tag = values.tag;
if (!tag) throw new Error('Expected --tag <v-semver>');
const name = archiveName(tag);
const out = resolve(root, values.out ?? 'release-out');

async function run(label: string, command: string[], cwd = root): Promise<void> {
  await runReleaseCommand(label, command, {
    cwd,
    env: { ...process.env, CI: 'true' },
  });
}
function output(command: string[]): string {
  const child = Bun.spawnSync(command, { cwd: root, stderr: 'inherit' });
  if (child.exitCode !== 0) throw new Error(`${command[0]} failed`);
  return child.stdout.toString().trim();
}
if (output(['git', 'cat-file', '-t', `refs/tags/${tag}`]) !== 'tag')
  throw new Error('Release tag must be annotated');
const revision = output(['git', 'rev-parse', `refs/tags/${tag}^{commit}`]);
mkdirSync(out, { recursive: true });
const archive = join(out, name);
console.error(`[release] Preparing ${tag} at ${revision}; output: ${out}`);
console.error('[release] Local validation and smoke tests run before any asset upload');
let splitReady = false;
try {
  await verifySlidesArtifacts(out, tag.slice(1), revision);
  splitReady = true;
} catch {
  // Missing or incomplete artifacts are rebuilt from the annotated tag in isolation.
}
if ((await reuseLocalArchive(out, tag, revision)) && splitReady) {
  console.log(`Reusing verified application and npm artifacts for ${tag}`);
} else {
  const scratch = mkdtempSync(join(tmpdir(), 'dbx-slides-release-'));
  const source = join(scratch, 'source');
  const staged = join(scratch, 'staged');
  const bundle = join(staged, 'dbx-slides');
  const smoke = join(scratch, 'smoke');
  let added = false;
  try {
    await run('Create isolated release checkout', [
      'git',
      'worktree',
      'add',
      '--detach',
      source,
      revision,
    ]);
    added = true;
    await run(
      'Install release build dependencies',
      ['bun', 'install', '--frozen-lockfile'],
      source,
    );
    await run('Typecheck the release server', ['bun', 'run', 'typecheck', 'apps/server'], source);
    await run(
      'Run server, launcher and release tests',
      [
        'bun',
        'test',
        'apps/server/test',
        'scripts/release-assets.test.ts',
        'scripts/release.test.ts',
        'scripts/prepare-runtime.test.ts',
        'packages/slides/test',
        '--timeout',
        '0',
      ],
      source,
    );
    const split = join(scratch, 'split');
    await run(
      'Build launcher and server npm archives',
      [
        'bun',
        'scripts/build-slides-package.ts',
        '--out',
        split,
        '--version',
        tag.slice(1),
        '--revision',
        revision,
      ],
      source,
    );
    await run(
      'Smoke-test packaged launcher and server',
      [
        'bun',
        'scripts/smoke-slides-package.ts',
        '--client',
        join(split, clientArchiveName(tag.slice(1))),
        '--server',
        join(split, serverArchiveName(tag.slice(1))),
      ],
      source,
    );
    await releaseStep('Verify launcher and server archives', () =>
      verifySlidesArtifacts(split, tag.slice(1), revision),
    );
    await run(
      'Build standalone application',
      [
        'bun',
        'scripts/build-application.ts',
        '--out',
        bundle,
        '--version',
        tag.slice(1),
        '--revision',
        revision,
      ],
      source,
    );
    // Archive before installation so no host-specific node_modules or readiness marker is shipped.
    const pending = join(scratch, name);
    await releaseStep('Compress standalone application archive', async () => {
      createApplicationArchive(staged, pending);
    });
    mkdirSync(smoke);
    await run('Extract application for smoke tests', ['tar', '-xzf', pending, '-C', smoke]);
    const extracted = join(smoke, 'dbx-slides');
    await run(
      'Prepare application runtime dependencies',
      ['bun', join(extracted, 'prepare.mjs')],
      extracted,
    );
    const marker = join(extracted, '.runtime-ready.json');
    const preparedInode = statSync(marker).ino;
    await run(
      'Check repeated preparation reuses the runtime',
      ['bun', join(extracted, 'prepare.mjs')],
      extracted,
    );
    if (statSync(marker).ino !== preparedInode)
      throw new Error('Repeated preparation did not reuse the completed installation');
    await run(
      'Check packaged CLI version',
      [join(extracted, 'bin/dbx-slides'), '--version', '--json'],
      scratch,
    );
    await run(
      'Check packaged server help',
      [join(extracted, 'bin/dbx-slides-server'), '--help'],
      scratch,
    );
    await run(
      'Smoke-test standalone application',
      ['bun', 'scripts/smoke-application.ts', '--root', extracted],
      source,
    );
    const hash = new Bun.CryptoHasher('sha256');
    for await (const chunk of Bun.file(pending).stream()) hash.update(chunk);
    const digest = hash.digest('hex');
    await Bun.write(archive, Bun.file(pending));
    writeFileSync(`${archive}.sha256`, `${digest}  ${name}\n`);
    await releaseStep('Verify final application archive and checksum', () =>
      verifyArchive(out, tag, revision),
    );
    for (const artifact of slidesArtifactNames(tag.slice(1)))
      copyFileSync(join(split, artifact), join(out, artifact));
    console.log(JSON.stringify({ archive, revision, digest }));
  } finally {
    if (added)
      await run('Remove isolated release checkout', [
        'git',
        'worktree',
        'remove',
        '--force',
        source,
      ]);
    rmSync(scratch, { recursive: true, force: true });
  }
}
