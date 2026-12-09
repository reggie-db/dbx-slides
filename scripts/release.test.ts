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
