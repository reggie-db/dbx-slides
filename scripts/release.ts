#!/usr/bin/env bun

import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { archiveName, hasApplicationAsset, reuseLocalArchive } from './release-assets.ts';
import { slidesArtifactNames, verifySlidesArtifacts } from './slides-artifacts.ts';
import { runReleaseCommand } from './release-progress.ts';

type Bump = 'patch' | 'minor' | 'major';

const root = resolve(import.meta.dir, '..');
const stableTag = /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

export function nextReleaseTag(current?: string, bump: Bump = 'patch'): string {
  const match = current === undefined ? null : stableTag.exec(current);
  if (!match) return 'v0.1.0';
  let major = Number(match[1]);
  let minor = Number(match[2]);
  let patch = Number(match[3]);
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
  if (![major, minor, patch].every(Number.isSafeInteger))
    throw new Error(`Release version exceeds the safe integer range: ${current}`);
  return `v${major}.${minor}.${patch}`;
}

/** Legacy fork tags do not participate in the new stable semantic release line. */
export function latestReleaseTag(tags: readonly string[]): string | undefined {
  return tags
    .filter((tag) => stableTag.test(tag))
    .sort((a, b) => Bun.semver.order(b.slice(1), a.slice(1)))[0];
}

/** A release retry must not move npm latest back to an older stable or legacy version. */
export function assertNpmReleaseTag(tag: string, tags: readonly string[]): void {
  if (!stableTag.test(tag))
    throw new Error('npm publication requires a stable v<major>.<minor>.<patch> tag');
  const latest = latestReleaseTag(tags);
  if (latest !== tag) throw new Error(`npm publication requires newest stable tag ${latest}`);
}

function run(
  command: string[],
  options: { capture?: boolean; env?: NodeJS.ProcessEnv; cwd?: string } = {},
): string {
  console.log(`$ ${command.join(' ')}`);
  const result = Bun.spawnSync(command, {
    cwd: options.cwd ?? root,
    env: options.env ?? process.env,
    stdout: options.capture ? 'pipe' : 'inherit',
    stderr: 'inherit',
  });
  if (result.exitCode !== 0) throw new Error(`${command[0]} failed (${result.exitCode})`);
  return result.stdout?.toString().trim() ?? '';
}

function releaseTagFromRepository(): string | undefined {
  const tags = run(['git', 'tag', '--list', 'v*'], {
    capture: true,
  });
  return latestReleaseTag(tags.split('\n'));
}

export function assertReleaseCheckout(directory: string): string {
  const git = (...args: string[]) => run(['git', ...args], { cwd: directory, capture: true });
  const branch = git('branch', '--show-current');
  if (!branch) throw new Error('Cannot release from detached HEAD');
  if (git('ls-files', '--unmerged')) throw new Error('Resolve existing merge conflicts first');
  for (const ref of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'REBASE_HEAD']) {
    const active = Bun.spawnSync(['git', 'rev-parse', '--verify', '--quiet', ref], {
      cwd: directory,
      stdout: 'ignore',
      stderr: 'ignore',
    });
    if (active.exitCode === 0) throw new Error(`Finish the existing ${ref} operation first`);
  }
  if (branch !== 'main') {
    const worktrees = git('worktree', 'list', '--porcelain');
    if (worktrees.split('\n').includes('branch refs/heads/main'))
      throw new Error('main is held by another worktree; integrate there before releasing');
  }
  return branch;
}

/** Git owns merge planning and application; never resolve conflicts or force a push. */
export function integrateReleaseBranch(directory: string): void {
  const branch = assertReleaseCheckout(directory);
  const git = (...args: string[]) => run(['git', ...args], { cwd: directory, capture: true });
  if (git('status', '--porcelain')) throw new Error('Commit pending changes before integration');
  const merge = (ref: string) => {
    const preview = Bun.spawnSync(['git', 'merge-tree', '--write-tree', 'HEAD', ref], {
      cwd: directory,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    if (preview.exitCode !== 0) {
      throw new Error(`Cannot merge ${ref} into main cleanly; integrate manually and retry`);
    }
    try {
      git('merge', '--no-edit', ref);
    } catch (error) {
      const merging = Bun.spawnSync(['git', 'rev-parse', '--verify', '--quiet', 'MERGE_HEAD'], {
        cwd: directory,
        stdout: 'ignore',
        stderr: 'ignore',
      });
      if (merging.exitCode === 0) git('merge', '--abort');
      throw error;
    }
  };
  try {
    if (branch !== 'main') git('switch', 'main');
    merge('origin/main');
    if (branch !== 'main') merge(branch);
  } catch (error) {
    if (branch !== 'main') git('switch', branch);
    throw error;
  }
}

async function assertReleaseBranch(): Promise<string> {
  const branch = assertReleaseCheckout(root);
  await runReleaseCommand(
    'Fetch origin main and tags',
    ['git', 'fetch', 'origin', 'main', '--tags'],
    {
      cwd: root,
    },
  );
  return branch;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      bump: { type: 'string', default: 'patch' },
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
      'bootstrap-npm': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
  });
  if (values.help) {
    console.log(`Usage: bun run release [options]

Default: commit changes, merge cleanly into updated main, bump the latest stable tag
(or start at v0.1.0), build assets, push, dispatch release once, and wait for publication.

  --bump patch|minor|major    Version component (default: patch)
  --tag <tag>                 Exact new annotated tag
  --resume <tag>              Resume an existing draft without moving its tag
  --no-local-build            Require an existing verified local or uploaded asset
  --no-commit                 Require a clean working tree
  --no-branch                 Require main instead of switching/merging
  --no-push                   Stop after local tag and optional build
  --no-dispatch               Stop after staging draft assets
  --no-wait                   Return after workflow dispatch
  --bootstrap-npm             Explicitly use NPM_TOKEN for npm publication
  --repo <owner/repo>         Repository (default: reggie-db/dbx-slides)
  --out <directory>           Local archive directory (default: release-out)
  --dry-run                   Inspect version without mutations
`);
    return;
  }
  const bump = values.bump as Bump;
  if (!['patch', 'minor', 'major'].includes(bump)) {
    throw new Error('--bump must be patch, minor or major');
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
  const canPush = await runReleaseCommand(
    'Check GitHub release permissions',
    ['gh', 'api', `repos/${values.repo}`, '--jq', '.permissions.push'],
    { cwd: root, capture: true },
  );
  if (canPush !== 'true') throw new Error('GitHub authentication does not have push permission');
  const branch = await assertReleaseBranch();
  if (values['no-branch'] && branch !== 'main') {
    throw new Error('--no-branch requires main');
  }
  const tag = values.resume ?? values.tag ?? nextReleaseTag(releaseTagFromRepository(), bump);
  if (values.resume)
    archiveName(tag); // Existing legacy drafts can still be resumed.
  else if (!stableTag.test(tag)) throw new Error('--tag must use stable v<major>.<minor>.<patch>');
  const exists = Boolean(run(['git', 'tag', '--list', tag], { capture: true }));
  if (exists && !values.resume) {
    throw new Error(`Tag already exists: ${tag}`);
  }
  if (!exists && values.resume) throw new Error(`Cannot resume missing local tag ${tag}`);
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
  integrateReleaseBranch(root);
  if (values.resume) {
    run(['git', 'merge-base', '--is-ancestor', `refs/tags/${tag}^{commit}`, 'HEAD']);
  } else {
    run(['git', 'tag', '-a', tag, '-m', `Release ${tag}`]);
  }
  const revision = run(['git', 'rev-parse', `refs/tags/${tag}^{commit}`], { capture: true });
  console.error(`[release] Target: ${values.repo} ${tag} at ${revision}`);
  // Packaged boot fetches skills at this exact commit, including during artifact smokes.
  // Publish the source before building; the release tag is pushed only after validation.
  if (!values['no-push'])
    await runReleaseCommand(
      'Push main before cold skill-fetch smoke tests',
      ['git', 'push', 'origin', 'main'],
      { cwd: root },
    );
  const out = resolve(root, values.out);
  mkdirSync(out, { recursive: true });
  // Check uploaded and local assets before building, on new releases as well as resume.
  const releases: unknown = JSON.parse(
    await runReleaseCommand(
      `Inspect existing GitHub assets for ${tag}`,
      ['gh', 'api', `repos/${values.repo}/releases?per_page=100`],
      { cwd: root, capture: true },
    ),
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
    console.error(
      '[release] Building and validating local artifacts; asset upload has not started',
    );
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
    await runReleaseCommand(
      'Download existing launcher and server archives',
      [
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
      ],
      { cwd: root },
    );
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
  await runReleaseCommand(`Push validated release tag ${tag}`, ['git', 'push', 'origin', tag], {
    cwd: root,
  });
  if (!existing) {
    await runReleaseCommand(
      `Create GitHub draft ${tag}`,
      [
        'gh',
        'release',
        'create',
        tag,
        '--repo',
        values.repo,
        '--verify-tag',
        '--generate-notes',
        '--draft',
      ],
      { cwd: root },
    );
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
  if (missingSplit.length) {
    for (const name of missingSplit) {
      const size = (Bun.file(resolve(out, name)).size / 1024 / 1024).toFixed(1);
      console.error(`[release] Pending upload: ${name} (${size} MiB)`);
    }
    await runReleaseCommand(
      `Upload launcher/server artifacts to GitHub draft ${tag}`,
      [
        'gh',
        'release',
        'upload',
        tag,
        '--repo',
        values.repo,
        ...missingSplit.map((name) => resolve(out, name)),
      ],
      { cwd: root },
    );
  }
  console.log(`Staged ${name}; GitHub only verifies and publishes`);
  if (values['no-dispatch']) {
    console.log(`Draft ${tag} is ready; dispatch release.yml to finish`);
    return;
  }
  const before = new Date().toISOString();
  await runReleaseCommand(
    `Dispatch publication workflow for ${tag}`,
    [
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
      ...(values['bootstrap-npm'] ? ['-f', 'bootstrap_npm=true'] : []),
    ],
    { cwd: root },
  );
  if (values['no-wait']) return;
  let runId = '';
  console.error(`[release] Waiting for GitHub to register the publication workflow for ${tag}`);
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
  await runReleaseCommand(
    `Wait for GitHub verification and publication (run ${runId})`,
    ['gh', 'run', 'watch', runId, '--repo', values.repo, '--exit-status'],
    { cwd: root },
  );
  run(['gh', 'release', 'view', tag, '--repo', values.repo, '--json', 'url', '--jq', '.url']);
}

if (import.meta.main) await main();
