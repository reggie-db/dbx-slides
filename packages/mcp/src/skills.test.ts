import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SkillCommit,
  SkillRepository,
  SkillRegistry,
  SKILL_INDEX_URI,
  loadSkills,
} from './skills.ts';

const cleanups: string[] = [];
afterEach(async () => {
  for (const path of cleanups.splice(0)) await rm(path, { recursive: true, force: true });
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'mcp-skills-'));
  cleanups.push(root);
  const folder = join(root, 'example');
  await mkdir(join(folder, 'references'), { recursive: true });
  await writeFile(
    join(folder, 'SKILL.md'),
    '---\nname: example\ndescription: Read business objectives\nmetadata:\n  category: planning\n---\n# Instructions\nRead references/card.json.\n',
  );
  await writeFile(join(folder, 'references/card.json'), '{"objective":"Improve efficiency"}\n');
  return { root, folder };
}

describe('repository skill registry', () => {
  it('discovers the fork skills without a maintained copy of their metadata', async () => {
    const loaded = await loadSkills({}, {});
    expect(loaded.summaries().map(({ name }) => name)).toEqual([
      'dbx-slides-api',
      'dbx-slides-authoring',
      'dbx-slides-bulk-edit',
      'dbx-slides-business-value',
      'dbx-slides-create',
      'dbx-slides-presentation-design',
      'dbx-slides-verify',
      'dbx-slides-whole-deck',
    ]);
    const business = loaded.get('skill://dbx-slides-business-value/SKILL.md');
    expect(business.resources.some(({ uri }) => uri.endsWith('/references/catalog.json'))).toBe(
      true,
    );
    const path = fileURLToPath(
      new URL('../../../skills/dbx-slides-business-value/references/catalog.json', import.meta.url),
    );
    const bytes = await readFile(path);
    const resource = business.resources.find(({ uri }) =>
      uri.endsWith('/references/catalog.json'),
    )!;
    expect(resource).toMatchObject({
      size: bytes.length,
      digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
    });
    expect(await loaded.read(resource.uri)).toMatchObject({
      contents: [{ text: bytes.toString('utf8') }],
    });
    expect(
      loaded
        .directory('skill://dbx-slides-business-value/references')
        .some(({ name, mimeType }) => name === 'recipes' && mimeType === 'inode/directory'),
    ).toBe(true);
    const index = await loaded.read(SKILL_INDEX_URI);
    expect(JSON.stringify(index)).toContain('dbx-slides-business-value');
    expect(JSON.stringify(index)).not.toContain('sha256:');
  });

  it('preserves frontmatter, complete manifests and immutable metadata snapshots', async () => {
    const { root } = await fixture();
    const loaded = await SkillRegistry.open(root);
    const entry = loaded.list()[0]!;
    expect(entry.frontmatter.metadata).toEqual({ category: 'planning' });
    expect(entry.resources).toHaveLength(2);
    entry.frontmatter.name = 'changed';
    expect(loaded.list()[0]?.frontmatter.name).toBe('example');
    expect(loaded.directory('skill://example')).toHaveLength(2);
  });

  it('denies unknown files, traversal, URL aliases and directories as files', async () => {
    const { root } = await fixture();
    const loaded = await SkillRegistry.open(root);
    for (const uri of [
      'skill://unknown/SKILL.md',
      'skill://example/../SKILL.md',
      'skill://example/%2e%2e/SKILL.md',
      'skill://example/references',
      'skill://example/references/card.json?x=1',
    ])
      await expect(loaded.read(uri)).rejects.toThrow('Unknown');
    expect(() => loaded.get('skill://example/references/card.json')).toThrow('Unknown');
    expect(() => loaded.directory('skill://example/SKILL.md')).toThrow('Unknown');
  });

  it('rejects symlinks at boot and detects post-boot file replacement', async () => {
    const { root, folder } = await fixture();
    const loaded = await SkillRegistry.open(root);
    await writeFile(join(folder, 'references/card.json'), 'changed');
    await expect(loaded.read('skill://example/references/card.json')).rejects.toThrow(
      'content changed',
    );
    await rm(join(folder, 'references/card.json'));
    await symlink(join(folder, 'SKILL.md'), join(folder, 'references/card.json'));
    await expect(loaded.read('skill://example/references/card.json')).rejects.toThrow(
      'path changed',
    );
    await expect(SkillRegistry.open(root)).rejects.toThrow('Symlink');
  });

  it('rejects malformed frontmatter and mutable commit selectors', async () => {
    const { root, folder } = await fixture();
    await writeFile(
      join(folder, 'SKILL.md'),
      '---\nname: example\ndescription: One\nname: example\n---\n',
    );
    await expect(SkillRegistry.open(root)).rejects.toThrow();
    for (const value of ['main', 'v1', 'abcdef0', '', '../escape'])
      expect(SkillCommit.safeParse(value).success).toBe(false);
    expect(SkillCommit.parse('A'.repeat(40))).toBe('a'.repeat(40));
    for (const value of [
      '../..',
      'owner/..',
      'owner/.',
      'owner/repo/extra',
      'https://github.com/owner/repo',
    ])
      expect(SkillRepository.safeParse(value).success).toBe(false);
    expect(SkillRepository.parse('Owner/Repo')).toBe('owner/repo');
  });
});
