#!/usr/bin/env bun

import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { archiveName, hasApplicationAsset, reuseLocalArchive } from './release-assets.ts';
import { slidesArtifactNames, verifySlidesArtifacts } from './slides-artifacts.ts';

type Bump = 'dbx' | 'patch' | 'minor' | 'major';

const root = resolve(import.meta.dir, '..');
const semver = /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-dbx\.([1-9][0-9]*))?$/;

export function nextReleaseTag(current: string, bump: Bump = 'dbx'): string {
  const match = semver.exec(current);
  if (!match) throw new Error(`Cannot bump unsupported release tag ${current}`);
  let major = Number(match[1]);
  let minor = Number(match[2]);
  let patch = Number(match[3]);
  const dbx = Number(match[4] || 0);
  if (bump === 'dbx') return `v${major}.${minor}.${patch}-dbx.${dbx + 1}`;
  if (bump === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (bump === 'minor') {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }
  return `v${major}.${minor}.${patch}-dbx.1`;
}

function run(
  command: string[],
  options: { capture?: boolean; env?: NodeJS.ProcessEnv } = {},
): string {
  console.log(`$ ${command.join(' ')}`);
  const result = Bun.spawnSync(command, {
    cwd: root,
    env: options.env ?? process.env,
    stdout: options.capture ? 'pipe' : 'inherit',
    stderr: 'inherit',
  });
  if (result.exitCode !== 0) throw new Error(`${command[0]} failed (${result.exitCode})`);
  return result.stdout?.toString().trim() ?? '';
}

function releaseTagFromRepository(): string {
  const tags = run(['git', 'tag', '--merged', 'HEAD', '--list', 'v*', '--sort=-version:refname'], {
    capture: true,
  });
  const tag = tags.split('\n').find((candidate) => semver.test(candidate));
  if (!tag) throw new Error('No supported release tag exists on this branch');
  return tag;
}

function assertReleaseBranch(): string {
  const branch = run(['git', 'branch', '--show-current'], { capture: true });
  if (!branch) throw new Error('Cannot release from detached HEAD');
  run(['git', 'fetch', 'origin', 'main', '--tags']);
  // Only fast-forward branch integration is automatic; no hidden merge or conflict resolution.
  run(['git', 'merge-base', '--is-ancestor', 'origin/main', 'HEAD']);
  return branch;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      bump: { type: 'string', default: 'dbx' },
      tag: { type: 'string' },
      resume: { type: 'string' },
      repo: { type: 'string', default: 'reggie-db/dbx-slides' },
      out: { type: 'string', default: 'release-out' },
      'no-local-build': { type: 'boolean' },
      'no-commit': { type: 'boolean' },
      'no-push': { type: 'boolean' },
      'no-dispatch': { type: 'boolean' },
      'no-wait': { type: 'boolean' },
      'no-branch': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
  });
  if (values.help) {
    console.log(`Usage: bun run release [options]

Default: commit changes, fast-forward to main, bump dbx revision, build the matching
application assets, push, stage a draft, dispatch release once, and wait for publication.

  --bump dbx|patch|minor|major  Version component (default: dbx)
  --tag <tag>                 Exact new annotated tag
  --resume <tag>              Resume an existing draft without moving its tag
  --no-local-build            Require an existing verified local or uploaded asset
  --no-commit                 Require a clean working tree
  --no-branch                 Require main instead of switching/fast-forwarding
  --no-push                   Stop after local tag and optional build
  --no-dispatch               Stop after staging draft assets
  --no-wait                   Return after workflow dispatch
  --repo <owner/repo>         Repository (default: reggie-db/dbx-slides)
  --out <directory>           Local archive directory (default: release-out)
  --dry-run                   Inspect version without mutations
`);
    return;
  }
  const bump = values.bump as Bump;
  if (!['dbx', 'patch', 'minor', 'major'].includes(bump)) {
    throw new Error('--bump must be dbx, patch, minor or major');
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(values.repo)) {
    throw new Error('--repo must be owner/repository');
  }
  const remote = run(['git', 'remote', 'get-url', '--push', 'origin'], { capture: true });
  const remotePath = remote.replace(/\.git$/, '');
  if (!remotePath.endsWith(`/${values.repo}`) && !remotePath.endsWith(`:${values.repo}`)) {
    throw new Error(`origin does not point to ${values.repo}`);
  }
  if (values.tag && values.resume) throw new Error('--tag and --resume are mutually exclusive');
  // Select a locally authenticated owner account without changing the shared gh login.
  if (!process.env.GH_TOKEN && !process.env.GITHUB_TOKEN) {
    const account = Bun.spawnSync(['gh', 'auth', 'token', '--user', values.repo.split('/')[0]!], {
      stdout: 'pipe',
      stderr: 'ignore',
    });
    if (account.exitCode === 0) process.env.GH_TOKEN = account.stdout.toString().trim();
  }
  const canPush = run(['gh', 'api', `repos/${values.repo}`, '--jq', '.permissions.push'], {
    capture: true,
  });
  if (canPush !== 'true') throw new Error('GitHub authentication does not have push permission');
  const branch = assertReleaseBranch();
  if (values['no-branch'] && branch !== 'main') {
    throw new Error('--no-branch requires main');
  }
  const tag = values.resume ?? values.tag ?? nextReleaseTag(releaseTagFromRepository(), bump);
  if (!semver.test(tag)) throw new Error('--tag must use v<major>.<minor>.<patch>-dbx.<revision>');
  const exists = Boolean(run(['git', 'tag', '--list', tag], { capture: true }));
  if (exists && !values.resume) {
    throw new Error(`Tag already exists: ${tag}`);
  }
  if (!exists && values.resume) throw new Error(`Cannot resume missing local tag ${tag}`);
  // Preflight branch switching before committing or tagging.
  if (branch !== 'main') {
    const worktrees = run(['git', 'worktree', 'list', '--porcelain'], { capture: true });
    if (worktrees.split('\n').includes('branch refs/heads/main')) {
      throw new Error('main is held by another worktree; integrate there before releasing');
    }
  }
  if (values['dry-run']) {
    console.log(
      `Would release ${tag} from ${run(['git', 'rev-parse', 'HEAD'], { capture: true })}`,
    );
    return;
  }
  if (values.resume && run(['git', 'status', '--porcelain'], { capture: true })) {
    throw new Error('--resume requires a clean working tree');
  }
  if (!values.resume && !values['no-commit']) {
    run(['git', 'add', '-A']);
    const staged = Bun.spawnSync(['git', 'diff', '--cached', '--quiet'], { cwd: root });
    if (staged.exitCode === 1) run(['git', 'commit', '-m', `Release ${tag}`]);
    else if (staged.exitCode !== 0) throw new Error('Could not inspect staged changes');
  } else if (!values.resume && run(['git', 'status', '--porcelain'], { capture: true })) {
    throw new Error('--no-commit requires a clean working tree');
  }
  if (branch !== 'main') {
    run(['git', 'switch', 'main']);
    run(['git', 'merge', '--ff-only', branch]);
  }
  if (values.resume) {
    run(['git', 'merge-base', '--is-ancestor', `refs/tags/${tag}^{commit}`, 'HEAD']);
  } else {
    run(['git', 'tag', '-a', tag, '-m', `Release ${tag}`]);
  }
  const revision = run(['git', 'rev-parse', `refs/tags/${tag}^{commit}`], { capture: true });
  // Packaged boot fetches skills at this exact commit, including during artifact smokes.
  // Publish the source before building; the release tag is pushed only after validation.
  if (!values['no-push']) run(['git', 'push', 'origin', 'main']);
  const out = resolve(root, values.out);
  mkdirSync(out, { recursive: true });
  // Check uploaded and local assets before building, on new releases as well as resume.
  const releases: unknown = JSON.parse(
    run(['gh', 'api', `repos/${values.repo}/releases?per_page=100`], { capture: true }),
  );
  if (!Array.isArray(releases)) throw new Error('Invalid GitHub release list');
  const existing = releases.find(
    (entry): entry is Record<string, unknown> =>
      typeof entry === 'object' && entry !== null && entry.tag_name === tag,
  );
  if (existing && existing.draft !== true) throw new Error('Published releases are immutable');
  const assets = existing?.assets;
  const names = Array.isArray(assets)
    ? assets.flatMap((asset) =>
        typeof asset === 'object' &&
        asset !== null &&
        'name' in asset &&
        typeof asset.name === 'string'
          ? [asset.name]
          : [],
      )
    : [];
  const uploaded = hasApplicationAsset(names, tag);
  const name = archiveName(tag);
  if (await reuseLocalArchive(out, tag, revision)) {
    console.log('Reusing the verified local application archive');
  } else if (uploaded) {
    run(['bun', 'scripts/release-assets.ts', '--tag', tag, '--repo', values.repo, '--dir', out]);
    console.log('Reusing the verified uploaded application archive');
  } else if (values['no-local-build']) {
    throw new Error(
      `Missing ${name}. Build it with bun run release:bundle -- --tag ${tag}, then --resume ${tag}. No GitHub build is scheduled.`,
    );
  } else {
    run(['bun', 'run', 'release:bundle', '--', '--tag', tag, '--out', out]);
  }
  const splitNames = slidesArtifactNames(tag.slice(1));
  let splitReady = false;
  try {
    await verifySlidesArtifacts(out, tag.slice(1), revision);
    splitReady = true;
  } catch {
    // Check release assets before scheduling any local build.
  }
  if (!splitReady && splitNames.every((name) => names.includes(name))) {
    run([
      'gh',
      'release',
      'download',
      tag,
      '--repo',
      values.repo,
      '--dir',
      out,
      '--clobber',
      ...splitNames.flatMap((name) => ['--pattern', name]),
    ]);
    await verifySlidesArtifacts(out, tag.slice(1), revision);
    splitReady = true;
  }
  if (!splitReady) {
    if (values['no-local-build'])
      throw new Error('Missing verified launcher/server artifacts; run release:bundle first');
    run(['bun', 'run', 'release:bundle', '--', '--tag', tag, '--out', out]);
    await verifySlidesArtifacts(out, tag.slice(1), revision);
  }
  if (values['no-push']) {
    console.log(`Created local tag ${tag}; push it and dispatch release.yml when ready`);
    return;
  }
  run(['git', 'push', 'origin', tag]);
  if (!existing) {
    run([
      'gh',
      'release',
      'create',
      tag,
      '--repo',
      values.repo,
      '--verify-tag',
      '--generate-notes',
      '--draft',
    ]);
  }
  if (!uploaded) {
    run([
      'bun',
      'scripts/release-assets.ts',
      '--tag',
      tag,
      '--repo',
      values.repo,
      '--dir',
      out,
      '--upload',
    ]);
  }
  const missingSplit = splitNames.filter((name) => !names.includes(name));
  if (missingSplit.length)
    run([
      'gh',
      'release',
      'upload',
      tag,
      '--repo',
      values.repo,
      ...missingSplit.map((name) => resolve(out, name)),
    ]);
  console.log(`Staged ${name}; GitHub only verifies and publishes`);
  if (values['no-dispatch']) {
    console.log(`Draft ${tag} is ready; dispatch release.yml to finish`);
    return;
  }
  const before = new Date().toISOString();
  run([
    'gh',
    'workflow',
    'run',
    'release.yml',
    '--repo',
    values.repo,
    '--ref',
    'main',
    '-f',
    `tag=${tag}`,
  ]);
  if (values['no-wait']) return;
  let runId = '';
  for (let attempt = 0; attempt < 20 && !runId; attempt += 1) {
    await Bun.sleep(1_000);
    runId = run(
      [
        'gh',
        'run',
        'list',
        '--repo',
        values.repo,
        '--workflow',
        'release.yml',
        '--event',
        'workflow_dispatch',
        '--limit',
        '20',
        '--json',
        'databaseId,createdAt,displayTitle',
        '--jq',
        `[.[] | select(.createdAt >= "${before}" and .displayTitle == "Release ${tag}")][0].databaseId // empty`,
      ],
      { capture: true },
    );
  }
  if (!runId) throw new Error('Release workflow did not start');
  run(['gh', 'run', 'watch', runId, '--repo', values.repo, '--exit-status']);
  run(['gh', 'release', 'view', tag, '--repo', values.repo, '--json', 'url', '--jq', '.url']);
}

if (import.meta.main) await main();
