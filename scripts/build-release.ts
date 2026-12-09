#!/usr/bin/env bun

import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { DEFAULT_SERVER_DECK } from '../apps/server/src/shared.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const semver =
  /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const parsed = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    out: { type: 'string' },
    tag: { type: 'string' },
  },
  strict: true,
});

const tag = parsed.values.tag;
if (tag === undefined || !semver.test(tag)) {
  throw new TypeError('usage: bun run release:bundle -- --tag <v-semver> [--out <directory>]');
}

const outputDirectory = resolve(root, parsed.values.out ?? 'release-out');
const version = tag.slice(1);
const archiveName = `dbx-slides-${version}-${process.platform}-${process.arch}.tar.gz`;
const archive = join(outputDirectory, archiveName);
const checksum = `${archive}.sha256`;
const scratch = mkdtempSync(join(tmpdir(), 'dbx-slides-release-'));
const source = join(scratch, 'source');
const work = join(scratch, 'work');
const stagedRoot = join(work, 'root');
const bundle = join(stagedRoot, 'dbx-slides');
const smoke = join(work, 'smoke');
const ciEnvironment = { ...process.env, CI: 'true' };

async function run(command: string[], cwd = root, env = process.env): Promise<void> {
  const child = Bun.spawn(command, { cwd, env, stderr: 'inherit', stdout: 'inherit' });
  const exitCode = await child.exited;
  if (exitCode !== 0) throw new Error(`${command.join(' ')} exited ${exitCode}`);
}

function outputOf(command: string[], cwd = root): string {
  const result = Bun.spawnSync(command, { cwd, stderr: 'inherit' });
  if (result.exitCode !== 0) throw new Error(`${command.join(' ')} exited ${result.exitCode}`);
  return result.stdout.toString().trim();
}

async function sha256(path: string): Promise<string> {
  const hasher = new Bun.CryptoHasher('sha256');
  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk);
  return hasher.digest('hex');
}

const tagType = outputOf(['git', 'cat-file', '-t', `refs/tags/${tag}`]);
if (tagType !== 'tag') throw new TypeError('release tag must be annotated');
const revision = outputOf(['git', 'rev-parse', `refs/tags/${tag}^{commit}`]);

let worktreeAdded = false;
try {
  await run(['git', 'worktree', 'add', '--detach', source, revision]);
  worktreeAdded = true;

  mkdirSync(outputDirectory, { recursive: true });
  rmSync(archive, { force: true });
  rmSync(checksum, { force: true });
  mkdirSync(join(bundle, 'apps'), { recursive: true });
  mkdirSync(join(bundle, 'bin'), { recursive: true });
  mkdirSync(join(bundle, 'decks'), { recursive: true });
  mkdirSync(join(bundle, 'contracts'), { recursive: true });
  mkdirSync(join(bundle, 'resources/theme/src'), { recursive: true });
  mkdirSync(join(bundle, 'resources/fonts'), { recursive: true });

  await run(
    ['pnpm', '--filter', '@turboslide/server...', 'install', '--frozen-lockfile'],
    source,
    ciEnvironment,
  );
  await run(['pnpm', '--filter', '@turboslide/cli', 'build'], source, ciEnvironment);
  await run(
    [
      'pnpm',
      '--filter',
      '@turboslide/cli',
      'deploy',
      '--legacy',
      '--prod',
      join(bundle, 'apps/cli'),
    ],
    source,
    ciEnvironment,
  );
  await run(
    [
      'pnpm',
      '--filter',
      '@turboslide/server',
      'deploy',
      '--legacy',
      '--prod',
      join(bundle, 'apps/server'),
    ],
    source,
    ciEnvironment,
  );

  mkdirSync(join(bundle, 'apps/cli/dist'), { recursive: true });
  cpSync(join(source, 'apps/cli/dist'), join(bundle, 'apps/cli/dist'), { recursive: true });
  cpSync(
    join(source, 'packages/theme/src/gt-ink-paper'),
    join(bundle, 'resources/theme/src/gt-ink-paper'),
    { recursive: true },
  );
  cpSync(join(source, 'packages/theme/assets'), join(bundle, 'resources/theme/assets'), {
    recursive: true,
  });
  cpSync(join(source, 'packages/fonts/assets'), join(bundle, 'resources/fonts/assets'), {
    recursive: true,
  });
  cpSync(join(source, 'packages/fonts/export'), join(bundle, 'resources/fonts/export'), {
    recursive: true,
  });
  mkdirSync(join(bundle, 'resources/fonts/src'), { recursive: true });
  cpSync(
    join(source, 'packages/fonts/src/inter.css'),
    join(bundle, 'resources/fonts/src/inter.css'),
  );
  cpSync(join(source, 'skills'), join(bundle, 'skills'), { recursive: true });
  cpSync(join(source, DEFAULT_SERVER_DECK), join(bundle, DEFAULT_SERVER_DECK), { recursive: true });

  for (const file of [
    'describe.json',
    'llms.txt',
    'llms-full.txt',
    'manifest.json',
    'mcp-tools.json',
    'openapi.json',
  ]) {
    cpSync(join(source, 'packages/agent/generated', file), join(bundle, 'contracts', file));
  }
  cpSync(join(source, 'LICENSE'), join(bundle, 'LICENSE'));
  cpSync(join(source, 'THIRD_PARTY_NOTICES.md'), join(bundle, 'THIRD_PARTY_NOTICES.md'));

  const executable = join(bundle, 'bin/dbx-slides');
  writeFileSync(
    executable,
    `#!/bin/sh
set -eu
root="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
export TURBOSLIDE_PACKAGES_DIR="\${TURBOSLIDE_PACKAGES_DIR:-$root/resources}"
exec bun "$root/apps/cli/dist/main.mjs" "$@"
`,
  );
  chmodSync(executable, 0o755);
  const serverExecutable = join(bundle, 'bin/dbx-slides-server');
  writeFileSync(
    serverExecutable,
    `#!/bin/sh
set -eu
root="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
exec bun "$root/apps/server/src/main.ts" "$@"
`,
  );
  chmodSync(serverExecutable, 0o755);

  const release = {
    formatVersion: 1,
    name: 'dbx-slides',
    version,
    revision,
    upstreamRepository: 'Kevin-Liu-01/Turboslide',
    platform: process.platform,
    architecture: process.arch,
    node: outputOf(['node', '--version']),
    bun: Bun.version,
    entrypoints: {
      cli: 'bin/dbx-slides',
      server: 'bin/dbx-slides-server',
      defaultDeck: DEFAULT_SERVER_DECK,
      skills: 'skills',
    },
    contracts: {
      describe: 'contracts/describe.json',
      manifest: 'contracts/manifest.json',
      mcpTools: 'contracts/mcp-tools.json',
      openapi: 'contracts/openapi.json',
      llms: 'contracts/llms.txt',
      llmsFull: 'contracts/llms-full.txt',
    },
    mcp: {
      runtimeSchemaDialect: 'http://json-schema.org/draft-07/schema#',
      repeatedInputSchemas: 'ref',
    },
  };
  writeFileSync(join(bundle, 'release.json'), `${JSON.stringify(release, null, 2)}\n`);

  await run([executable, '--version'], root);
  await run([serverExecutable, '--help'], root);
  const packagedVersion = JSON.parse(outputOf([executable, '--version', '--json'], root)) as {
    version?: unknown;
  };
  if (packagedVersion.version === '0.0.0' || typeof packagedVersion.version !== 'string') {
    throw new Error('the packaged CLI did not resolve its release version');
  }
  await run(['tar', '-C', stagedRoot, '-czf', archive, 'dbx-slides']);
  const digest = await sha256(archive);
  writeFileSync(checksum, `${digest}  ${archiveName}\n`);

  mkdirSync(smoke, { recursive: true });
  await run(['tar', '-C', smoke, '-xzf', archive]);
  await run([join(smoke, 'dbx-slides/bin/dbx-slides'), '--version'], root);
  await run([join(smoke, 'dbx-slides/bin/dbx-slides-server'), '--help'], root);

  console.log(JSON.stringify({ archive, checksum, digest, release }, null, 2));
} finally {
  if (worktreeAdded) {
    await run(['git', 'worktree', 'remove', '--force', source]);
  }
  rmSync(scratch, { force: true, recursive: true });
}
