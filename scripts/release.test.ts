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
