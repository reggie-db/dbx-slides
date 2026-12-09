import { createHash } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { installPackage } from '@antfu/install-pkg';
import { DEPENDENCY_LOCK, READY_FILE, RELEASE_FILE, RuntimeReadySchema } from './protocol.ts';
export const RUNTIME_READY_FILE = READY_FILE;
export const RUNTIME_LOCKFILE = DEPENDENCY_LOCK;

export function requireBunVersion(actual: string, minimum: string): void {
  const parse = (value: string) => {
    if (!/^\d+\.\d+\.\d+$/.test(value)) throw new Error('Invalid Bun version');
    return value.split('.').map(Number);
  };
  const a = parse(actual);
  const b = parse(minimum);
  for (const [i, value] of a.entries()) {
    if (value > b[i]!) return;
    if (value < b[i]!) throw new Error(`dbx-slides needs Bun ${minimum} or newer`);
  }
}

/**
 * Called in the consumer's staging directory under its existing installation lock.
 * No cache, lock, global installation or application compilation is created here.
 */
export async function prepareRuntime(root: string): Promise<void> {
  const manifest = JSON.parse(await readFile(join(root, RELEASE_FILE), 'utf8')) as {
    revision: string;
    runtime: { minimumVersion: string };
  };
  requireBunVersion(Bun.version, manifest.runtime.minimumVersion);
  const [pkg, lock] = await Promise.all([
    readFile(join(root, 'package.json')),
    readFile(join(root, RUNTIME_LOCKFILE)),
  ]);
  const signature = createHash('sha256')
    .update(pkg)
    .update(lock)
    .update(`${manifest.revision}:${process.platform}:${process.arch}:${Bun.version}`)
    .digest('hex');
  const marker = join(root, RUNTIME_READY_FILE);
  const valid = async () => {
    const { dependencies } = JSON.parse(pkg.toString()) as {
      dependencies: Record<string, string>;
    };
    // Resolve from the staged package, never from the checkout running the preparation.
    const script = `
const sharp = (await import('sharp')).default;
await sharp({ create: { width: 1, height: 1, channels: 4, background: '#fff' } }).png().toBuffer();
const { JSDOM } = await import('jsdom');
const window = new JSDOM('').window;
window.close();
${
  'playwright-core' in dependencies
    ? `const { chromium } = await import('playwright-core');
if (typeof chromium.launch !== 'function') throw new Error('Invalid Playwright installation');`
    : ''
}
const skills = await import('skills');
if (typeof skills.resolveSource !== 'function' || typeof skills.installSkills !== 'function' || typeof skills.getSupportedAgents !== 'function') throw new Error('Invalid skills installation');
`;
    const result = Bun.spawn([process.execPath, '--eval', script], {
      cwd: root,
      stdout: 'ignore',
      stderr: 'ignore',
    });
    return (await result.exited) === 0;
  };
  let current: unknown;
  try {
    current = JSON.parse(await readFile(marker, 'utf8'));
  } catch {
    // Missing or interrupted preparation must run the frozen install again.
  }
  if (
    typeof current === 'object' &&
    current !== null &&
    'signature' in current &&
    current.signature === signature &&
    (await valid())
  )
    return;
  await rm(marker, { force: true });
  await installPackage([], {
    cwd: root,
    packageManager: 'bun',
    silent: true,
    additionalArgs: ['--production', '--frozen-lockfile'],
  });
  if (!(await valid())) throw new Error('dbx-slides runtime dependency validation failed');
  const pending = `${marker}.${process.pid}.tmp`;
  try {
    await writeFile(pending, JSON.stringify(RuntimeReadySchema.parse({ signature })));
    await rename(pending, marker);
  } finally {
    await rm(pending, { force: true });
  }
}
