import { expect, test } from 'bun:test';
import { nextReleaseTag } from './release.ts';

test('the default release bump advances the fork release revision', () => {
  expect(nextReleaseTag('v2026.12.8-dbx.7')).toBe('v2026.12.8-dbx.8');
  expect(nextReleaseTag('v1.2.3')).toBe('v1.2.3-dbx.1');
});

test('semantic bumps reset the fork release revision', () => {
  expect(nextReleaseTag('v1.2.3-dbx.7', 'patch')).toBe('v1.2.4-dbx.1');
  expect(nextReleaseTag('v1.2.3-dbx.7', 'minor')).toBe('v1.3.0-dbx.1');
  expect(nextReleaseTag('v1.2.3-dbx.7', 'major')).toBe('v2.0.0-dbx.1');
});

test('unsupported tags fail instead of guessing', () => {
  expect(() => nextReleaseTag('v1.2.3-rc.1')).toThrow('unsupported');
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
        steps: { name?: string; run?: string; env?: Record<string, string> }[];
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
  const smoke = release.steps.find((step) => step.name === 'Check and smoke the exact packages')!;
  expect(smoke.run).toContain('bun scripts/smoke-slides-package.ts');
  expect(smoke.run).toContain('bunx publint@');
  const publish = npm.steps.find(
    (step) => step.name === 'Publish with OIDC or bootstrap the initial package',
  )!;
  expect(publish.env?.NODE_AUTH_TOKEN).toBe(
    "${{ inputs.bootstrap_npm && secrets.NPM_TOKEN || '' }}",
  );
  expect(publish.run).not.toContain('npm stage publish');
  expect(publish.run).toContain('Missing NPM_TOKEN bootstrap secret');
  expect(publish.run).toContain('npm publish "$client"');
  expect(publish.run).toContain('dist.integrity');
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
});
