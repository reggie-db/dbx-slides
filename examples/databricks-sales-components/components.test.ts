import { describe, expect, it } from 'bun:test';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { createDispatcher } from '../../packages/agent/src/dispatch.ts';
import { blockTextPaths } from '../../packages/schema/src/catalog.ts';
import { slideBlocks } from '../../packages/schema/src/deck.ts';
import { getAt } from '../../packages/schema/src/pointer.ts';
import { parseAuthor } from '../../packages/schema/src/mutations.ts';
import { THEME_IDS } from '../../packages/schema/src/brand.ts';
import { SHEET_HEIGHT, SHEET_WIDTH } from '../../packages/schema/src/render.ts';
import { validateDocument } from '../../packages/schema/src/validate.ts';
import { openFileStore } from '../../packages/store/src/file-store.ts';
import { lintLists } from '../../apps/cli/src/deps/theme.ts';
import { registerStoreActions } from '../../apps/cli/src/store-actions.ts';
import { componentDocument, costBridge, DBX_TOOLS_BRAND } from './components.ts';
import catalog from './catalog.json' with { type: 'json' };
import { COMPONENT_SKILL_URL, componentCard, componentIndex } from './resources.ts';

describe('Business value component fixtures', () => {
  it('validates natively and matches every ranked component exactly once', () => {
    const document = componentDocument();
    expect(validateDocument(document).issues).toEqual([]);
    expect(document.deck.sections[0]?.slideIds).toEqual(catalog.components.map((c) => c.id));
    expect(new Set(catalog.components.map((c) => c.id)).size).toBe(catalog.components.length);
    expect(Object.values(catalog.weights).reduce((sum, weight) => sum + weight, 0)).toBe(100);
    expect(catalog.components.map((c) => c.rank)).toEqual(
      catalog.components.map((_, index) => index + 1),
    );
    for (const component of catalog.components) {
      expect(component.sources.length).toBeGreaterThan(0);
      for (const source of component.sources) {
        const [id] = source.split(':');
        expect(existsSync(new URL(`${catalog.sourceNotes}/${id}.md`, import.meta.url))).toBe(true);
      }
      const weighted =
        Object.entries(catalog.weights).reduce(
          (sum, [key, weight]) =>
            sum + component.scores[key as keyof typeof component.scores] * weight,
          0,
        ) / 5;
      expect(component.score).toBe(weighted);
    }
    expect(catalog.components.map((c) => c.score)).toEqual(
      catalog.components.map((c) => c.score).sort((a, b) => b - a),
    );
  });

  it('keeps the optional dbx-tools brand synchronized and valid', () => {
    for (const [name, brand] of [['dbx-tools', DBX_TOOLS_BRAND]] as const) {
      const document = componentDocument();
      document.deck.brand = brand;
      expect(validateDocument(document).issues).toEqual([]);
      expect(
        JSON.parse(readFileSync(new URL(`./brands/${name}.json`, import.meta.url), 'utf8')),
      ).toEqual(brand);
      expect(
        JSON.parse(
          readFileSync(new URL(`assets/brands/${name}.json`, COMPONENT_SKILL_URL), 'utf8'),
        ),
      ).toEqual(brand);
    }
  });

  it('installs without external files, private references or commercial-role wording', () => {
    const dir = mkdtempSync(join(tmpdir(), 'component-skill-'));
    const installed = join(dir, 'installed');
    try {
      cpSync(COMPONENT_SKILL_URL, installed, { recursive: true });
      for (const path of readdirSync(installed, { recursive: true, encoding: 'utf8' })) {
        const file = join(installed, path);
        expect(lstatSync(file).isSymbolicLink()).toBe(false);
        if (!lstatSync(file).isFile()) continue;
        const text = readFileSync(file, 'utf8');
        expect(text).not.toMatch(
          /\b(sales|customers?|buyers?)\b|source (kit|material)|supplied|original deck|databricks/i,
        );
        if (path.endsWith('.md')) {
          for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
            const target = match[1]?.split('#')[0];
            if (!target || /^https?:/.test(target)) continue;
            const local = resolve(dirname(file), target);
            expect(local.startsWith(`${installed}${sep}`)).toBe(true);
            expect(existsSync(local)).toBe(true);
          }
        }
      }
      for (const entry of componentIndex()) {
        for (const path of [entry.card, entry.slide]) {
          const file = resolve(installed, path);
          expect(file.startsWith(`${installed}${sep}`)).toBe(true);
          const text = readFileSync(file, 'utf8');
          expect(text).not.toMatch(/databricks|unity catalog|lakeflow|mlflow|delta lake|genie/i);
          const resource = JSON.parse(text);
          if (path === entry.slide) expect(resource).not.toHaveProperty('brand');
        }
      }
      const recipes = JSON.parse(
        readFileSync(join(installed, 'references/recipes/index.json'), 'utf8'),
      ) as { id: string; recipe: string }[];
      expect(recipes).toHaveLength(5);
      const knownIds = new Set(componentIndex().map((entry) => entry.id));
      for (const entry of recipes) {
        const recipePath = resolve(installed, entry.recipe);
        expect(recipePath.startsWith(`${installed}${sep}`)).toBe(true);
        const recipe = JSON.parse(readFileSync(recipePath, 'utf8')) as {
          id: string;
          audience: string;
          purpose: string;
          requiredInputs: string[];
          steps: { component: string; question: string; inputs: string }[];
        };
        expect(recipe.id).toBe(entry.id);
        expect(recipe.audience.length).toBeGreaterThan(10);
        expect(recipe.purpose.length).toBeGreaterThan(10);
        expect(recipe.requiredInputs.length).toBeGreaterThanOrEqual(3);
        expect(recipe.steps.length).toBeGreaterThanOrEqual(3);
        expect(new Set(recipe.steps.map((step) => step.component)).size).toBe(recipe.steps.length);
        for (const step of recipe.steps) {
          expect(knownIds.has(step.component)).toBe(true);
          expect(step.question.length).toBeGreaterThan(10);
          expect(step.inputs.length).toBeGreaterThan(10);
        }
      }
      expect(componentDocument().deck.brand).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('assembles an installed narrative through native slide insertion and revision checks', async () => {
    const root = mkdtempSync(join(tmpdir(), 'value-recipe-'));
    try {
      const installed = join(root, 'skill');
      cpSync(COMPONENT_SKILL_URL, installed, { recursive: true });
      const recipe = JSON.parse(
        readFileSync(join(installed, 'references/recipes/evidence-review.json'), 'utf8'),
      ) as { steps: { component: string }[] };
      const catalog = JSON.parse(
        readFileSync(join(installed, 'references/catalog.json'), 'utf8'),
      ) as { id: string; slide: string }[];
      const deckDir = join(root, 'deck');
      const document = componentDocument();
      const seed = structuredClone(document.slides['agenda']);
      if (!seed) throw new Error('Missing seed slide');
      seed.id = 'seed';
      document.deck.sections = [{ id: 'review', name: 'Review', slideIds: [seed.id] }];
      mkdirSync(join(deckDir, 'slides'), { recursive: true });
      writeFileSync(join(deckDir, 'deck.json'), JSON.stringify(document.deck));
      writeFileSync(join(deckDir, 'slides', `${seed.id}.json`), JSON.stringify(seed));
      const store = openFileStore({ dir: deckDir });
      const dispatcher = createDispatcher();
      registerStoreActions(dispatcher, { store, lint: lintLists() });
      const context = { author: parseAuthor('agent:recipe-test'), deckDir };
      let after = seed.id;
      for (const step of recipe.steps) {
        const entry = catalog.find((row) => row.id === step.component);
        if (!entry) throw new Error(`Unknown component ${step.component}`);
        const slide = JSON.parse(readFileSync(join(installed, entry.slide), 'utf8'));
        const result = await dispatcher.dispatch(
          'slide.insert',
          { sectionId: 'review', after, slide, baseRevision: await store.revision() },
          context,
        );
        expect(result).toMatchObject({ slide: { id: step.component } });
        after = step.component;
      }
      const read = await store.read();
      expect(read.issues).toEqual([]);
      expect(read.document.deck.sections[0]?.slideIds).toEqual([
        'seed',
        ...recipe.steps.map((step) => step.component),
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps generated native files in sync with their composition source', () => {
    const document = componentDocument();
    const read = (name: string): unknown =>
      JSON.parse(readFileSync(new URL(`./deck/${name}.json`, import.meta.url), 'utf8'));
    expect(read('deck')).toEqual(document.deck);
    for (const [id, slide] of Object.entries(document.slides)) {
      expect(read(`slides/${id}`)).toEqual(slide);
    }
  });

  it('publishes self-contained cards and native resources for every selectable component', () => {
    const index = JSON.parse(
      readFileSync(new URL('references/catalog.json', COMPONENT_SKILL_URL), 'utf8'),
    );
    expect(index).toEqual(componentIndex());
    for (const entry of componentIndex()) {
      expect(entry.description.length).toBeGreaterThan(15);
      for (const resource of [entry.card, entry.slide]) {
        expect(new URL(resource, COMPONENT_SKILL_URL).href).toStartWith(COMPONENT_SKILL_URL.href);
        expect(existsSync(new URL(resource, COMPONENT_SKILL_URL))).toBe(true);
      }
      const slide = componentDocument().slides[entry.id];
      if (!slide) throw new Error(`Missing ${entry.id}`);
      const card = JSON.parse(readFileSync(new URL(entry.card, COMPONENT_SKILL_URL), 'utf8'));
      expect(card).toEqual(componentCard(slide));
      expect(JSON.parse(readFileSync(new URL(entry.slide, COMPONENT_SKILL_URL), 'utf8'))).toEqual(
        slide,
      );
      expect(card.requiredSlots.length).toBeGreaterThan(0);
      for (const input of componentCard(slide).requiredSlots) {
        const block = slideBlocks(slide).find((row) => row.block.id === input.block)?.block;
        expect(block).toBeDefined();
        expect(getAt(block, input.pointer)).toBe(input.text);
      }
    }
  });

  it('maps every placeholder to its exact native text pointer', () => {
    const expected = Object.fromEntries(
      Object.values(componentDocument().slides).map((slide) => [
        slide.id,
        slideBlocks(slide).flatMap(({ block, slot }) =>
          blockTextPaths(block).flatMap((pointer) => {
            const value = getAt(block, pointer);
            return typeof value === 'string' && value.includes('{{')
              ? [{ block: block.id, slot, pointer, text: value }]
              : [];
          }),
        ),
      ]),
    );
    expect(JSON.parse(readFileSync(new URL('./slots.json', import.meta.url), 'utf8'))).toEqual(
      expected,
    );
  });

  it('inserts all artifacts and edits a slot through the native dispatcher and file store', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'value-components-'));
    const installed = join(dir, 'installed-skill');
    try {
      cpSync(COMPONENT_SKILL_URL, installed, { recursive: true });
      const document = componentDocument();
      const seed = structuredClone(document.slides['proof-scorecard']);
      if (!seed) throw new Error('Missing scorecard');
      seed.id = 'seed';
      document.deck.sections = [{ id: 'components', name: 'Components', slideIds: [seed.id] }];
      mkdirSync(join(dir, 'slides'));
      writeFileSync(join(dir, 'deck.json'), JSON.stringify(document.deck));
      writeFileSync(join(dir, 'slides', `${seed.id}.json`), JSON.stringify(seed));
      const store = openFileStore({ dir });
      const dispatcher = createDispatcher();
      registerStoreActions(dispatcher, { store, lint: lintLists() });
      const context = { author: parseAuthor('agent:component-test'), deckDir: dir };
      let after = seed.id;
      for (const entry of componentIndex()) {
        const component = JSON.parse(readFileSync(join(installed, entry.slide), 'utf8'));
        const result = await dispatcher.dispatch(
          'slide.insert',
          {
            sectionId: 'components',
            after,
            slide: component,
            baseRevision: await store.revision(),
          },
          context,
        );
        expect(result).toMatchObject({ slide: { id: component.id } });
        after = component.id;
      }
      await dispatcher.dispatch(
        'block.set',
        {
          slideId: 'proof-scorecard',
          blockId: 'headline',
          path: '/text',
          value: 'The proof meets the agreed threshold',
          baseRevision: await store.revision(),
        },
        context,
      );
      const read = await store.read();
      expect(read.issues).toEqual([]);
      expect(read.document.deck.sections[0]?.slideIds).toHaveLength(catalog.components.length + 1);
      expect(
        slideBlocks(read.document.slides['proof-scorecard']!).find(
          ({ block }) => block.id === 'headline',
        )?.block,
      ).toMatchObject({ text: 'The proof meets the agreed threshold' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uses only editable blocks and semantic colors inside sheet bounds', () => {
    for (const slide of Object.values(componentDocument().slides)) {
      const blocks = slideBlocks(slide).map((entry) => entry.block);
      expect(new Set(blocks.map((b) => b.id)).size).toBe(blocks.length);
      for (const block of blocks) {
        expect(['html', 'dia', 'picture', 'shot', 'material']).not.toContain(block.type);
        expect(block.pos).toBeDefined();
        const p = block.pos;
        if (!p) throw new Error('Missing position');
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.x + p.w).toBeLessThanOrEqual(SHEET_WIDTH);
        expect(p.y + p.h).toBeLessThanOrEqual(SHEET_HEIGHT);
      }
      const json = JSON.stringify(blocks);
      expect(json).not.toMatch(/#[0-9a-f]{6}/i);
      expect(json).not.toContain('"family"');
    }
  });

  it('validates every native theme independently of the optional kit', () => {
    for (const theme of THEME_IDS) {
      const document = componentDocument();
      delete document.deck.brand;
      document.deck.theme = theme;
      expect(validateDocument(document).issues).toEqual([]);
    }
  });

  it('reconciles a bridge with savings and transition costs using data-driven geometry', () => {
    const slide = costBridge(
      100,
      [
        { label: 'Saving', value: -30 },
        { label: 'Transition', value: 10 },
        { label: 'No change', value: 0 },
      ],
      '$k / year',
    );
    const blocks = slideBlocks(slide).map((b) => b.block);
    expect(blocks.find((b) => b.id === 'bar-5-value')).toMatchObject({ text: '80' });
    expect(blocks.find((b) => b.id === 'bar-3-value')).toMatchObject({ text: '+10' });
    const baseline = blocks.find((b) => b.id === 'bar-1-shape')?.pos?.h ?? 0;
    const proposed = blocks.find((b) => b.id === 'bar-5-shape')?.pos?.h ?? 0;
    expect(proposed / baseline).toBeCloseTo(0.8);
    expect(blocks.find((b) => b.id === 'bar-4-shape')?.pos?.h).toBeGreaterThan(0);
  });

  it('refuses non-finite, overfull and impossible cost bridges', () => {
    expect(() => costBridge(0, [{ label: 'x', value: 0 }], 'index')).toThrow();
    expect(() => costBridge(100, [], 'index')).toThrow();
    expect(() => costBridge(100, [{ label: 'x', value: NaN }], 'index')).toThrow();
    expect(() => costBridge(100, [{ label: 'x', value: -101 }], 'index')).toThrow();
    expect(() =>
      costBridge(Number.MAX_VALUE, [{ label: 'x', value: Number.MAX_VALUE }], 'index'),
    ).toThrow();
    expect(() =>
      costBridge(
        100,
        Array.from({ length: 5 }, () => ({ label: 'x', value: 1 })),
        'index',
      ),
    ).toThrow();
  });

  it('keeps geometry finite for very small and very large representable costs', () => {
    for (const baseline of [Number.MIN_VALUE, 1e308]) {
      const blocks = slideBlocks(costBridge(baseline, [{ label: 'Unchanged', value: 0 }], 'index'));
      for (const { block } of blocks) {
        const p = block.pos;
        expect(p).toBeDefined();
        expect([p?.x, p?.y, p?.w, p?.h].every(Number.isFinite)).toBe(true);
      }
    }
  });
});
