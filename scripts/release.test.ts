import { afterEach, describe, expect, jest, mock, spyOn, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  assertNpmReleaseTag,
  assertReleaseCheckout,
  dispatchPublication,
  integrateReleaseBranch,
  latestReleaseTag,
  nextReleaseTag,
} from './release.ts';
import { releaseStep, runReleaseCommand } from './release-progress.ts';

describe('release progress', () => {
  afterEach(() => {
    jest.useRealTimers();
    mock.restore();
  });

  test('reports pending stages and stops heartbeats after completion', async () => {
    jest.useFakeTimers();
    const log = spyOn(console, 'error').mockImplementation(() => {});
    let complete!: (value: number) => void;
    const pending = releaseStep(
      'Load cold skills',
      () => new Promise<number>((done) => (complete = done)),
    );
    expect(log).toHaveBeenLastCalledWith('[release] Starting: Load cold skills');
    jest.advanceTimersByTime(15_000);
    expect(log).toHaveBeenLastCalledWith(
      expect.stringMatching(/Still running: Load cold skills \([\d.]+s elapsed\)/),
    );
    complete(42);
    expect(await pending).toBe(42);
    expect(log).toHaveBeenLastCalledWith(
      expect.stringMatching(/Done: Load cold skills \([\d.]+s\)/),
    );
    const count = log.mock.calls.length;
    jest.advanceTimersByTime(60_000);
    expect(log).toHaveBeenCalledTimes(count);
  });

  test('identifies failed stages, preserves the error and clears the heartbeat', async () => {
    jest.useFakeTimers();
    const log = spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('Git fetch failed');
    await expect(
      releaseStep('Start packaged server', async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(log).toHaveBeenLastCalledWith(
      expect.stringMatching(/Failed: Start packaged server \([\d.]+s\)/),
    );
    const count = log.mock.calls.length;
    jest.advanceTimersByTime(60_000);
    expect(log).toHaveBeenCalledTimes(count);
  });

  test('captures command stdout separately and does not log environment values', async () => {
    const log = spyOn(console, 'error').mockImplementation(() => {});
    const value = 'test-environment-value';
    const result = await runReleaseCommand(
      'Read command result',
      [process.execPath, '-e', 'console.log(process.env.RELEASE_PROGRESS_TEST_VALUE)'],
      { capture: true, env: { ...process.env, RELEASE_PROGRESS_TEST_VALUE: value } },
    );
    expect(result).toBe(value);
    expect(log.mock.calls.flat().join('\n')).not.toContain(value);
    expect(log.mock.calls[0]).toEqual(['[release] Starting: Read command result']);
    expect(log).toHaveBeenLastCalledWith(
      expect.stringMatching(/Done: Read command result \([\d.]+s\)/),
    );
  });

  test('command failures name the stage and exit status', async () => {
    const log = spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      runReleaseCommand(
        'Upload application',
        [process.execPath, '-e', 'console.log("upload diagnostic"); process.exit(7)'],
        { capture: true },
      ),
    ).rejects.toThrow(/Upload application: .* failed \(exit 7\)/);
    expect(log).toHaveBeenCalledWith('upload diagnostic');
    expect(log).toHaveBeenLastCalledWith(
      expect.stringMatching(/Failed: Upload application \([\d.]+s\)/),
    );
  });
});

test('publication dispatch returns without waiting and reports unconfirmed publication', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'slides-dispatch-test-'));
  const log = spyOn(console, 'log').mockImplementation(() => {});
  try {
    const executable = join(directory, 'gh');
    const calls = join(directory, 'calls');
    writeFileSync(
      executable,
      '#!/bin/sh\nprintf "%s\\n" "$*" >> "$DISPATCH_TEST_CALLS"\n[ "$1" = workflow ] && [ "$2" = run ]\n',
    );
    chmodSync(executable, 0o755);
    const env = {
      ...process.env,
      PATH: `${directory}:${process.env.PATH ?? ''}`,
      DISPATCH_TEST_CALLS: calls,
    };
    await dispatchPublication('example/slides', 'v1.2.3', { cwd: directory, env });
    await dispatchPublication('example/slides', 'v1.2.3', {
      cwd: directory,
      env,
      bootstrapNpm: true,
    });
    expect(readFileSync(calls, 'utf8').trim().split('\n')).toEqual([
      'workflow run release.yml --repo example/slides --ref main -f tag=v1.2.3',
      'workflow run release.yml --repo example/slides --ref main -f tag=v1.2.3 -f bootstrap_npm=true',
    ]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('publication are not yet confirmed'));
    writeFileSync(executable, '#!/bin/sh\nexit 7\n');
    await expect(
      dispatchPublication('example/slides', 'v1.2.3', { cwd: directory, env }),
    ).rejects.toThrow(/Dispatch publication workflow.*failed \(exit 7\)/);
  } finally {
    log.mockRestore();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the first semantic release starts at 0.1.0 without inheriting legacy versions', () => {
  for (const current of [undefined, '', 'not-a-version', 'v2026.12.8-dbx.20', 'v1.2.3-rc.1']) {
    expect(nextReleaseTag(current)).toBe('v0.1.0');
    expect(nextReleaseTag(current, 'major')).toBe('v0.1.0');
  }
});

test('semantic releases default to patch and support minor and major bumps', () => {
  expect(nextReleaseTag('v0.1.0')).toBe('v0.1.1');
  expect(nextReleaseTag('v1.2.3', 'patch')).toBe('v1.2.4');
  expect(nextReleaseTag('v1.2.3', 'minor')).toBe('v1.3.0');
  expect(nextReleaseTag('v1.2.3', 'major')).toBe('v2.0.0');
  expect(() => nextReleaseTag('v9007199254740991.0.0', 'major')).toThrow('safe integer');
});

test('latest release selection orders semantic tags and ignores legacy and malformed tags', () => {
  expect(latestReleaseTag([])).toBeUndefined();
  expect(latestReleaseTag(['v2026.12.8-dbx.20', 'release', 'v01.2.3'])).toBeUndefined();
  expect(latestReleaseTag(['v0.1.9', 'v2026.12.8-dbx.20', 'v0.1.10', 'v0.2.0-rc.1'])).toBe(
    'v0.1.10',
  );
  expect(latestReleaseTag(['v0.9.9', 'v1.0.0', 'v0.10.0'])).toBe('v1.0.0');
});

test('npm publication accepts only the newest stable tag', () => {
  const tags = ['v2026.12.8-dbx.20', 'v0.1.0', 'v0.1.1', 'v0.2.0-rc.1'];
  expect(() => assertNpmReleaseTag('v0.1.1', tags)).not.toThrow();
  expect(() => assertNpmReleaseTag('v0.1.0', tags)).toThrow('newest stable tag v0.1.1');
  expect(() => assertNpmReleaseTag('v2026.12.8-dbx.20', tags)).toThrow('stable');
  expect(() => assertNpmReleaseTag('v0.2.0-rc.1', tags)).toThrow('stable');
});

function withReleaseRepository(
  check: (directory: string, git: (...args: string[]) => string) => void,
): void {
  const directory = mkdtempSync(join(tmpdir(), 'dbx-slides-release-test-'));
  const git = (...args: string[]): string => {
    const result = Bun.spawnSync(['git', ...args], {
      cwd: directory,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    if (result.exitCode !== 0)
      throw new Error(`git ${args.join(' ')}: ${result.stderr.toString()}`);
    return result.stdout.toString().trim();
  };
  try {
    git('init', '-b', 'main');
    git('config', 'user.name', 'Release test');
    git('config', 'user.email', 'release@example.invalid');
    git('config', 'core.hooksPath', join(directory, 'no-hooks'));
    git('config', 'commit.gpgsign', 'false');
    writeFileSync(join(directory, 'value.txt'), 'initial\n');
    git('add', '.');
    git('commit', '-m', 'Initial');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    check(directory, git);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('release integration merges a diverged feature branch into updated main', () => {
  withReleaseRepository((directory, git) => {
    git('switch', '-c', 'feature');
    writeFileSync(join(directory, 'feature.txt'), 'feature\n');
    git('add', '.');
    git('commit', '-m', 'Feature');
    const feature = git('rev-parse', 'HEAD');
    git('switch', 'main');
    writeFileSync(join(directory, 'remote.txt'), 'remote\n');
    git('add', '.');
    git('commit', '-m', 'Remote');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('switch', 'feature');
    integrateReleaseBranch(directory);
    expect(git('branch', '--show-current')).toBe('main');
    expect(git('rev-parse', 'HEAD^2')).toBe(feature);
    expect(readFileSync(join(directory, 'feature.txt'), 'utf8')).toBe('feature\n');
    expect(readFileSync(join(directory, 'remote.txt'), 'utf8')).toBe('remote\n');
    expect(git('status', '--porcelain')).toBe('');
  });
});

test('release integration updates main when the caller is already on main', () => {
  withReleaseRepository((directory, git) => {
    git('switch', '-c', 'remote');
    writeFileSync(join(directory, 'remote.txt'), 'remote\n');
    git('add', '.');
    git('commit', '-m', 'Remote');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('switch', 'main');
    integrateReleaseBranch(directory);
    expect(git('rev-parse', 'HEAD')).toBe(git('rev-parse', 'origin/main'));
    expect(git('branch', '--show-current')).toBe('main');
  });
});

test('release integration preserves the source branch and main on a merge conflict', () => {
  withReleaseRepository((directory, git) => {
    git('switch', '-c', 'feature');
    writeFileSync(join(directory, 'value.txt'), 'feature\n');
    git('commit', '-am', 'Feature');
    const feature = git('rev-parse', 'HEAD');
    git('switch', 'main');
    writeFileSync(join(directory, 'value.txt'), 'main\n');
    git('commit', '-am', 'Main');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const main = git('rev-parse', 'HEAD');
    git('switch', 'feature');
    expect(() => integrateReleaseBranch(directory)).toThrow('Cannot merge feature');
    expect(git('branch', '--show-current')).toBe('feature');
    expect(git('rev-parse', 'HEAD')).toBe(feature);
    expect(git('rev-parse', 'main')).toBe(main);
    expect(git('status', '--porcelain')).toBe('');
    expect(git('tag', '--list')).toBe('');
  });
});

test('release integration refuses pending changes instead of overwriting them', () => {
  withReleaseRepository((directory, git) => {
    git('switch', '-c', 'feature');
    writeFileSync(join(directory, 'value.txt'), 'pending\n');
    expect(() => integrateReleaseBranch(directory)).toThrow('Commit pending changes');
    expect(git('branch', '--show-current')).toBe('feature');
    expect(readFileSync(join(directory, 'value.txt'), 'utf8')).toBe('pending\n');
  });
});

test('release preflight refuses another worktree holding main', () => {
  withReleaseRepository((directory, git) => {
    git('switch', '-c', 'feature');
    git('worktree', 'add', join(directory, 'main-checkout'), 'main');
    expect(() => assertReleaseCheckout(directory)).toThrow('main is held by another worktree');
    expect(git('branch', '--show-current')).toBe('feature');
  });
});

test('release preflight refuses an unfinished merge before committing changes', () => {
  withReleaseRepository((directory, git) => {
    writeFileSync(join(directory, '.git', 'MERGE_HEAD'), `${git('rev-parse', 'HEAD')}\n`);
    expect(() => assertReleaseCheckout(directory)).toThrow('Finish the existing MERGE_HEAD');
  });
});

test('workspace registry packages resolve through the installing machine registry', async () => {
  const lock = Bun.JSONC.parse(await Bun.file(new URL('../bun.lock', import.meta.url)).text()) as {
    packages: Record<string, readonly unknown[]>;
  };
  let registryPackages = 0;
  for (const entry of Object.values(lock.packages)) {
    if (entry.length < 4) continue; // Workspace links have no registry transport or integrity.
    expect(entry[1]).toBe('');
    expect(entry[3]).toMatch(/^sha512-/);
    registryPackages++;
  }
  expect(registryPackages).toBeGreaterThan(0);
});

test('release workflow supports keyless GitHub publication and explicit npm bootstrap', async () => {
  const workflow = Bun.YAML.parse(
    await Bun.file(new URL('../.github/workflows/release.yml', import.meta.url)).text(),
  ) as {
    on: {
      workflow_dispatch: {
        inputs: Record<string, { type: string; default?: boolean }>;
      };
    };
    jobs: Record<
      string,
      {
        if?: string;
        needs?: string;
        permissions: Record<string, string>;
        steps: { name?: string; if?: string; run?: string; env?: Record<string, string> }[];
      }
    >;
  };
  const inputs = workflow.on.workflow_dispatch.inputs;
  expect(inputs.publish_npm).toMatchObject({ type: 'boolean', default: true });
  expect(inputs.bootstrap_npm).toMatchObject({ type: 'boolean', default: false });
  const release = workflow.jobs.release!;
  const npm = workflow.jobs['publish-npm']!;
  expect(npm.needs).toBe('release');
  expect(npm.if).toBe('${{ inputs.publish_npm }}');
  expect(npm.permissions['id-token']).toBe('write');
  const verify = release.steps.find(
    (step) => step.name === 'Verify the exact prebuilt application',
  )!;
  expect(verify.run).toContain('bootstrap_npm requires publish_npm=true');
  expect(verify.run).toContain('scripts/release-assets.ts --allow-published');
  const stable = release.steps.find((step) => step.name === 'Require newest stable npm release')!;
  expect(stable.run).toContain('assertNpmReleaseTag');
  expect(stable.if).toBe('${{ inputs.publish_npm }}');
  const smoke = release.steps.find((step) => step.name === 'Check and smoke the exact packages')!;
  expect(smoke.run).toContain('bun scripts/smoke-slides-package.ts');
  expect(smoke.run).toContain('bunx publint@');
  const publish = npm.steps.find((step) => step.name === 'Publish to npm')!;
  expect(publish.env?.NODE_AUTH_TOKEN).toBe('${{ secrets.NPM_TOKEN }}');
  expect(publish.run).not.toContain('npm stage publish');
  expect(publish.run).toContain('Missing NPM_TOKEN secret');
  expect(publish.run).toContain('npm publish "$client"');
  expect(publish.run).toContain('dist.integrity');
  expect(publish.run).toContain('npm dist-tag add "@dbx-tools/slides@$version" latest');
  const installed = npm.steps.find(
    (step) => step.name === 'Verify npm latest and public package install',
  )!;
  expect(installed.run).toContain('bun install');
  expect(installed.run).toContain('dist-tags.latest');
  expect(installed.run).toContain('BUN_INSTALL_CACHE_DIR="$directory/pinned-cache"');
  expect(installed.run).toContain('bun add --exact @dbx-tools/slides');
  for (const job of Object.values(workflow.jobs)) {
    for (const step of job.steps) {
      if (!step.run) continue;
      const shell = Bun.spawnSync(['bash', '-n'], {
        stdin: Buffer.from(step.run),
        stdout: 'pipe',
        stderr: 'pipe',
      });
      expect(shell.stderr.toString()).toBe('');
      expect(shell.exitCode).toBe(0);
    }
  }
});

function withNpmWorkflow(
  stepName: string,
  env: NodeJS.ProcessEnv,
  check: (status: number, commands: string, diagnostic: string) => void,
): void {
  const directory = mkdtempSync(join(tmpdir(), 'slides-npm-workflow-'));
  try {
    const bin = join(directory, 'bin');
    const packages = join(directory, 'slides-packages');
    const calls = join(directory, 'commands');
    mkdirSync(bin);
    mkdirSync(packages);
    writeFileSync(calls, '');
    const archive = Buffer.from('identical immutable package');
    writeFileSync(join(packages, 'dbx-tools-slides-0.1.1.tgz'), archive);
    const stub = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const command = path.basename(process.argv[1]);
const userconfig = process.env.NPM_CONFIG_USERCONFIG && fs.existsSync(process.env.NPM_CONFIG_USERCONFIG)
  ? ' [' + fs.readFileSync(process.env.NPM_CONFIG_USERCONFIG, 'utf8').trim() + ']'
  : '';
fs.appendFileSync(process.env.CALLS, command + ' ' + args.join(' ') + userconfig + '\\n');
const retried = fs.existsSync(process.env.CALLS + '.retried');
if (command === 'npm' && args[0] === 'view') {
  if (args[2] === 'dist-tags.latest') {
    console.log(JSON.stringify(process.env.LATEST || (process.env.STALE_ONCE && !retried ? '2026.12.8-dbx.20' : '0.1.1')));
  } else if (process.env.VIEW_ERROR) {
    console.log(JSON.stringify({error: {code: process.env.VIEW_ERROR}}));
    process.exit(1);
  } else {
    console.log(JSON.stringify(process.env.INTEGRITY));
  }
} else if (command === 'bun') {
  if (process.env.TARBALL_404 || process.env.MISSING_ONCE && !retried) {
    console.error('tarball GET 404'); process.exit(1);
  }
  const target = path.join(process.cwd(), 'node_modules/@dbx-tools/slides');
  fs.mkdirSync(target, {recursive: true});
  const version = args[0] === 'add' && process.env.UNPINNED_VERSION || '0.1.1';
  fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify({version}));
} else if (command === 'sleep') {
  fs.writeFileSync(process.env.CALLS + '.retried', '');
}
`;
    for (const command of ['npm', 'bun', 'sleep']) {
      const file = join(bin, command);
      writeFileSync(file, stub);
      chmodSync(file, 0o755);
    }
    const workflow = Bun.YAML.parse(
      readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8'),
    ) as { jobs: Record<string, { steps: { name?: string; run?: string }[] }> };
    const step = workflow.jobs['publish-npm']!.steps.find((step) => step.name === stepName)!;
    const child = Bun.spawnSync(['bash', '-euo', 'pipefail', '-c', step.run!], {
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        TAG: 'v0.1.1',
        BOOTSTRAP_NPM: 'false',
        RUNNER_TEMP: directory,
        GITHUB_STEP_SUMMARY: join(directory, 'summary'),
        INTEGRITY: `sha512-${createHash('sha512').update(archive).digest('base64')}`,
        CALLS: calls,
        ...env,
      },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    check(child.exitCode, readFileSync(calls, 'utf8'), child.stderr.toString());
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('npm retry repairs latest without republishing identical package bytes', () => {
  withNpmWorkflow('Publish to npm', {}, (code, calls) => {
    expect(code).toBe(0);
    expect(calls).not.toContain('npm publish');
    expect(calls).toContain('npm dist-tag add @dbx-tools/slides@0.1.1 latest');
  });
});

test('npm publishes a missing version then assigns latest', () => {
  withNpmWorkflow(
    'Publish to npm',
    { VIEW_ERROR: 'E404', NODE_AUTH_TOKEN: 'npm-secret-token' },
    (code, calls) => {
      expect(code).toBe(0);
      expect(calls).toContain('--access public --tag latest --provenance');
      expect(calls).toContain('//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}');
      expect(calls.indexOf('npm publish')).toBeLessThan(calls.indexOf('npm dist-tag add'));
    },
  );
});

test('npm refuses integrity mismatches and registry errors without publishing or retagging', () => {
  for (const env of [{ INTEGRITY: 'sha512-mismatched' }, { VIEW_ERROR: 'E503' }]) {
    withNpmWorkflow('Publish to npm', env, (code, calls) => {
      expect(code).not.toBe(0);
      expect(calls).not.toContain('npm publish');
      expect(calls).not.toContain('npm dist-tag add');
    });
  }
});

test('npm verification fails on wrong latest, missing tarball or wrong unpinned version', () => {
  for (const env of [
    { LATEST: '2026.12.8-dbx.20' },
    { TARBALL_404: 'true' },
    { UNPINNED_VERSION: '2026.12.8-dbx.20' },
  ]) {
    withNpmWorkflow('Verify npm latest and public package install', env, (code, calls) => {
      expect(code).not.toBe(0);
      expect(calls.match(/sleep 20/g)).toHaveLength(23);
    });
  }
}, 0);

test('npm verification requires fresh pinned and unpinned Bun installs', () => {
  withNpmWorkflow('Verify npm latest and public package install', {}, (code, calls) => {
    expect(code).toBe(0);
    expect(calls).toContain('bun install');
    expect(calls).toContain('bun add --exact @dbx-tools/slides');
  });
});

test('npm verification waits for processed tags and tarballs without republishing', () => {
  for (const env of [{ STALE_ONCE: 'true' }, { MISSING_ONCE: 'true' }]) {
    withNpmWorkflow('Verify npm latest and public package install', env, (code, calls) => {
      expect(code).toBe(0);
      expect(calls).toContain('sleep 20');
      expect(calls).not.toContain('npm publish');
    });
  }
}, 0);

test('the fork check uses scoped Bun commands without the upstream build or acceptance suite', async () => {
  const pkg: { scripts: Record<string, string> } = await Bun.file(
    new URL('../package.json', import.meta.url),
  ).json();
  const prefix = 'bun run --sequential ';
  const command = pkg.scripts['check:server'];
  if (!command) throw new Error('Missing fork check command');
  expect(command.startsWith(prefix)).toBe(true);
  const tasks = command.slice(prefix.length).split(' ');
  expect(tasks).toEqual([
    'typecheck:server',
    'test:server',
    'test:slides',
    'test:release',
    'test:chrome',
    'lint:server',
    'format:check',
    'build:server',
  ]);
  for (const task of [...tasks, 'server', 'smoke:server', 'release', 'release:bundle']) {
    expect(pkg.scripts[task]).toBeDefined();
    expect(pkg.scripts[task]).not.toMatch(/\b(?:pnpm|turbo|bunx)\b|scripts\/check\.mjs/);
  }
  expect(pkg.scripts['typecheck:server']).toBe('tsc -b apps/server');
  expect(pkg.scripts['test:server']).toBe('bun run --filter @dbx-tools/slides-server test');
  expect(pkg.scripts.build).toBe('turbo run build');
  expect(pkg.scripts.check).toBe('node scripts/check.mjs');
  const releaseSource = await Bun.file(new URL('./release.ts', import.meta.url)).text();
  expect(releaseSource).toContain("'bootstrap-npm': { type: 'boolean' }");
  expect(releaseSource).toContain("'bootstrap_npm=true'");
});
