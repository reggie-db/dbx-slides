import { expect, test } from 'bun:test';
import { requireBunVersion } from './prepare-runtime.ts';

test('runtime requires a compatible Bun version', () => {
  requireBunVersion('1.4.4', '1.4.4');
  requireBunVersion('1.5.0', '1.4.4');
  expect(() => requireBunVersion('1.4.3', '1.4.4')).toThrow('1.4.4');
  expect(() => requireBunVersion('0.99.0', '1.4.4')).toThrow('1.4.4');
  expect(() => requireBunVersion('invalid', '1.4.4')).toThrow('Invalid Bun');
});
