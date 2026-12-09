import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as skills from 'skills';
import { afterEach, expect, it, vi } from 'vitest';
import { loadSkills, SKILLS_ENV, SKILLS_REPOSITORY } from './skills.ts';

vi.mock('skills', async (original) => {
  const actual = await original<typeof skills>();
  return {
    ...actual,
    resolveSource: vi.fn(actual.resolveSource),
    installSkills: vi.fn(actual.installSkills),
  };
});
const resolveSource = vi.mocked(skills.resolveSource);
const installSkills = vi.mocked(skills.installSkills);
const roots: string[] = [];
afterEach(async () => {
  resolveSource.mockRestore();
  installSkills.mockRestore();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'skill-cache-test-'));
  roots.push(root);
  const content = join(root, 'content');
  await mkdir(join(content, 'example'), { recursive: true });
  await writeFile(
    join(content, 'example/SKILL.md'),
    '---\nname: example\ndescription: Show objectives\n---\n# Instructions\n',
  );
  const originalResolve = resolveSource.getMockImplementation()!;
  const dispose = vi.fn(async () => {});
  const commit = 'a'.repeat(40);
  resolveSource.mockImplementation(async (source, options) =>
    source.startsWith('https://github.com/')
      ? {
          source: { input: source, type: 'github', url: source, commit },
          skills: [{ name: 'example', description: 'Show objectives' }],
          dispose,
        }
      : originalResolve(source, options),
  );
  installSkills.mockImplementation(async (source, options) => {
    const target = join(
      options!.cwd!,
      skills.getSupportedAgents().find(({ id }) => id === 'universal')!.projectSkillsDir,
    );
    await cp(content, target, { recursive: true });
    return {
      source:
        typeof source === 'string' ? { input: source, type: 'github', url: source } : source.source,
      installed: [
        {
          skill: 'example',
          agent: 'universal',
          scope: 'project',
          mode: 'copy',
          path: join(target, 'example'),
        },
      ],
      failed: [],
      skipped: [],
    };
  });
  return { root, commit, dispose, originalResolve };
}

it('fetches an immutable pin once at boot, coalesces sessions and reuses complete cache offline', async () => {
  const { root, commit, dispose } = await setup();
  const options = { skillsCommit: commit, skillsCacheDir: join(root, 'cache') };
  const first = loadSkills(options, {});
  expect(loadSkills(options, {})).toBe(first);
  expect((await first).summaries()[0]?.name).toBe('example');
  expect(dispose).toHaveBeenCalledOnce();
  expect(installSkills).toHaveBeenCalledWith(
    expect.any(Object),
    expect.objectContaining({
      agents: ['universal'],
      scope: 'project',
      mode: 'copy',
      lockfile: false,
      telemetry: false,
      duplicates: 'error',
      symlinks: 'reject',
    }),
  );
  expect(resolveSource).toHaveBeenCalledWith(
    `https://github.com/${SKILLS_REPOSITORY}/tree/${commit}/skills`,
    expect.objectContaining({ ref: commit }),
  );
  vi.resetModules();
  resolveSource.mockImplementation(async (source, resolveOptions) => {
    if (source.startsWith('https://')) throw new Error('Network is offline');
    const actual = await vi.importActual<typeof skills>('skills');
    return actual.resolveSource(source, resolveOptions);
  });
  const reboot = await import('./skills.ts');
  expect((await reboot.loadSkills(options, {})).summaries()).toEqual((await first).summaries());
  expect(installSkills).toHaveBeenCalledOnce();
  const marker = join(root, 'cache', SKILLS_REPOSITORY, commit, '.skills-ready.json');
  expect(JSON.parse(await readFile(marker, 'utf8')).commit).toBe(commit);
});

it('CLI options override env pins and a configured fetch failure is not replaced by local skills', async () => {
  const { root, commit } = await setup();
  const options = { skillsCommit: commit, skillsCacheDir: root };
  await loadSkills(options, {
    [SKILLS_ENV.commit]: 'b'.repeat(40),
    [SKILLS_ENV.cacheDir]: '/not-used',
  });
  resolveSource.mockRejectedValueOnce(new Error('GitHub unavailable'));
  await expect(
    loadSkills({ skillsCommit: 'c'.repeat(40), skillsCacheDir: root }, {}),
  ).rejects.toThrow('GitHub unavailable');
});

it('rejects downloaded commit mismatches before installation', async () => {
  const { root } = await setup();
  await expect(
    loadSkills({ skillsCommit: 'd'.repeat(40), skillsCacheDir: root }, {}),
  ).rejects.toThrow('pinned commit');
  expect(installSkills).not.toHaveBeenCalled();
});

it('checks cached bytes on the next boot and refuses corruption without changing another process snapshot', async () => {
  const { root, commit } = await setup();
  const options = { skillsCommit: commit, skillsCacheDir: root };
  await loadSkills(options, {});
  const agent = skills.getSupportedAgents().find(({ id }) => id === 'universal')!;
  await writeFile(
    join(root, SKILLS_REPOSITORY, commit, agent.projectSkillsDir, 'example/SKILL.md'),
    '---\nname: example\ndescription: Changed content\n---\n# Changed instructions\n',
  );
  vi.resetModules();
  const reboot = await import('./skills.ts');
  await expect(reboot.loadSkills(options, {})).rejects.toThrow('Invalid skills cache');
  expect(installSkills).toHaveBeenCalledOnce();
});
