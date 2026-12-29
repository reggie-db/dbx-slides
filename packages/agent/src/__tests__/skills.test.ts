// The skills test (SPEC 7.5; MILESTONES M4 item 3): the public SKILL.md files follow the standard
// shape, and the native reference tables agree with the action and rule tables by name.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { ACTION_IDS, actionsOn } from '@turboslide/schema/actions';
import { RULE_IDS } from '@turboslide/schema/rules';
import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from '../generate/contracts.ts';
import { generateManifest } from '../generate/manifest.ts';
import { generateBrowserApiReference } from '../generate/skills.ts';

const PRODUCT_SKILLS: Record<string, { reference: string; mentions: string[] }> = {
  'dbx-slides-create': { reference: 'grammar.md', mentions: ['slide.insert', 'baseRevision'] },
  'dbx-slides-api': {
    reference: 'actions.md',
    mentions: ['/api/actions', '/mcp', 'force', 'x-turboslide-author'],
  },
  'dbx-slides-verify': {
    reference: 'verification.md',
    mentions: ['judge bundle', 'judge-loop', 'turboslide fix'],
  },
};

const PUBLIC_SKILLS: Record<string, { reference: string; mentions: string[] }> = {
  ...PRODUCT_SKILLS,
  'dbx-slides-authoring': {
    reference: 'workflow.md',
    mentions: ['targetDeck', 'baseRevision', 'deck_update_slide', 'dbx-slides-verify'],
  },
  'dbx-slides-bulk-edit': {
    reference: 'recipes.md',
    mentions: ['native', 'targetDeck', 'baseRevision', 'deck_import_slides', 'deck_set_sections'],
  },
  'dbx-slides-whole-deck': {
    reference: 'build.md',
    mentions: ['native', 'targetDeck', 'baseRevision', 'editable'],
  },
  'dbx-slides-presentation-design': {
    reference: 'layouts.md',
    mentions: ['reading order', 'native', 'editable'],
  },
  'dbx-slides-business-value': {
    reference: 'catalog.json',
    mentions: ['native', 'targetDeck', 'baseRevision', 'editable'],
  },
};

const MAX_LINES = 50;

function read(path: string): string {
  return readFileSync(join(REPO_ROOT, path), 'utf8');
}

function frontMatter(text: string): Record<string, string> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (match === null) return {};
  const out: Record<string, string> = {};
  for (const line of (match[1] ?? '').split('\n')) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    out[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return out;
}

describe('the public skills', () => {
  it('publishes only namespaced skills and does not retain the full Studio skill', () => {
    const names = readdirSync(join(REPO_ROOT, 'skills')).filter((name) =>
      existsSync(join(REPO_ROOT, 'skills', name, 'SKILL.md')),
    );
    expect(names.sort()).toEqual(Object.keys(PUBLIC_SKILLS).sort());
    expect(names.every((name) => name.startsWith('dbx-slides-'))).toBe(true);
    expect(names.some((name) => /studio/.test(name))).toBe(false);
  });

  for (const [name, expected] of Object.entries(PUBLIC_SKILLS)) {
    it(`${name}/SKILL.md has the shape and points at its reference`, () => {
      const path = `skills/${name}/SKILL.md`;
      expect(existsSync(join(REPO_ROOT, path)), path).toBe(true);
      const text = read(path);
      const meta = frontMatter(text);
      expect(meta.name).toBe(name);
      expect(meta.description?.length ?? 0).toBeGreaterThan(40);
      const lines = text.trimEnd().split('\n').length;
      expect(lines, `${path} is ${lines} lines`).toBeLessThanOrEqual(MAX_LINES);
      expect(text).toContain(`references/${expected.reference}`);
      expect(existsSync(join(REPO_ROOT, `skills/${name}/references/${expected.reference}`))).toBe(
        true,
      );
      expect(text).toMatch(/\n## Completion/);
      for (const mention of expected.mentions) expect(text, mention).toContain(mention);
      expect(text).not.toContain('—');
      const yaml = read(`skills/${name}/agents/openai.yaml`);
      expect(yaml).toContain('display_name');
      expect(yaml).toContain(`$${name}`);
      for (const match of text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
        const target = match[1]!.split('#')[0]!;
        if (target !== '' && !/^[a-z]+:/i.test(target))
          expect(existsSync(join(REPO_ROOT, 'skills', name, target)), target).toBe(true);
      }
    });
  }

  it('are the skills the manifest names', () => {
    const manifest = generateManifest();
    expect(manifest.skills.map((skill) => skill.name).sort()).toEqual(
      Object.keys(PRODUCT_SKILLS).sort(),
    );
    for (const skill of manifest.skills)
      expect(existsSync(join(REPO_ROOT, skill.path)), skill.path).toBe(true);
  });
});

describe('the reference tables', () => {
  it('actions.md names every action with its transports, CLI usage and MCP tool', () => {
    const text = read('skills/dbx-slides-api/references/actions.md');
    for (const id of ACTION_IDS) expect(text, id).toContain(`\`${id}\``);
    /* a table cell escapes a pipe (markdownTable); motion.add's usage has alternatives */
    for (const spec of actionsOn('cli'))
      if (spec.cli) expect(text, spec.id).toContain(spec.cli.usage.replace(/\|/g, '\\|'));
    for (const spec of actionsOn('mcp'))
      if (spec.mcp) expect(text, spec.id).toContain(`\`${spec.mcp}\``);
  });

  it('the retained full Studio API generator names every window and standard action', () => {
    const text = generateBrowserApiReference();
    for (const spec of actionsOn('window')) expect(text, spec.id).toContain(`\`${spec.id}\``);
    for (const id of [
      'source.read',
      'source.apply',
      'controls.list',
      'control.activate',
      'control.set',
      'artifact.download',
    ])
      expect(text).toContain(`\`${id}\``);
  });

  it('verification.md names every rule and the evidence actions', () => {
    const text = read('skills/dbx-slides-verify/references/verification.md');
    for (const id of RULE_IDS) expect(text, id).toContain(`\`${id}\``);
    for (const id of [
      'render.slide',
      'render.sheet',
      'lint.run',
      'fix.run',
      'judge.bundle',
      'export.run',
    ])
      expect(text, id).toContain(`\`${id}\``);
    expect(text).toContain('judge:<lens>');
  });

  it('grammar.md names every rule', () => {
    const text = read('skills/dbx-slides-create/references/grammar.md');
    for (const id of RULE_IDS) expect(text, id).toContain(`\`${id}\``);
  });
});
