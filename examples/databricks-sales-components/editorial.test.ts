import { describe, expect, it } from 'bun:test';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDispatcher } from '../../packages/agent/src/dispatch.ts';
import { registerStoreActions } from '../../apps/cli/src/store-actions.ts';
import { lintLists } from '../../apps/cli/src/deps/theme.ts';
import { parseAuthor } from '../../packages/schema/src/mutations.ts';
import { getAt } from '../../packages/schema/src/pointer.ts';
import { openFileStore } from '../../packages/store/src/file-store.ts';
import { slideBlocks } from '../../packages/schema/src/deck.ts';
import { slideSchema } from '../../packages/schema/src/deck.ts';
import { componentDocument } from './components.ts';
import { validateDocument } from '../../packages/schema/src/validate.ts';
import { deliveryTimeline, rankedValue, routeComparison } from './editorial.ts';
import { editorialCards, editorialIndex, editorialResources } from './editorial-resources.ts';
import { COMPONENT_SKILL_URL, componentSlots } from './resources.ts';

const heading = {
  id: 'test',
  section: 'Plan',
  title: 'Decision',
  subtitle: 'Scope',
  source: 'Source',
};

describe('Editorial business-value variants', () => {
  it('uses valid native blocks, semantic colors, bounded geometry and resolved resource pointers', () => {
    for (const { slide } of editorialResources()) {
      expect(slideSchema.safeParse(slide).success).toBe(true);
      expect(componentSlots(slide).length).toBeGreaterThan(0);
      for (const { block } of slideBlocks(slide)) {
        expect(block.pos).toBeDefined();
        const box = block.pos!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.w).toBeLessThanOrEqual(1600);
        expect(box.y + box.h).toBeLessThanOrEqual(900);
        // Empty boxes still have native padding. A quantitative mark must opt out,
        // or CSS paints at least 32 px even when its position width is smaller.
        if (block.type === 'box') expect(block.padding).toBe(0);
      }
      const document = componentDocument();
      document.deck.sections = [{ id: 'editorial', name: 'Editorial', slideIds: [slide.id] }];
      document.slides = { [slide.id]: slide };
      expect(validateDocument(document).issues).toEqual([]);
      expect(JSON.stringify(slide)).not.toMatch(/#[0-9a-f]{6}|RaceTrac|Northstar|\/Users\//i);
    }
  });

  it('keeps installed resources and required-slot cards synchronized', () => {
    expect(editorialIndex()).toHaveLength(20);
    expect(
      JSON.parse(
        readFileSync(new URL('references/editorial/index.json', COMPONENT_SKILL_URL), 'utf8'),
      ),
    ).toEqual(editorialIndex());
    for (const { slide } of editorialResources()) {
      expect(
        JSON.parse(
          readFileSync(new URL(`assets/slides/${slide.id}.json`, COMPONENT_SKILL_URL), 'utf8'),
        ),
      ).toEqual(slide);
    }
    for (const card of editorialCards()) {
      expect(
        JSON.parse(
          readFileSync(
            new URL(`references/editorial/${card.id}.json`, COMPONENT_SKILL_URL),
            'utf8',
          ),
        ),
      ).toEqual(card);
    }
  });

  it('discovers installed variants, inserts them and edits every required slot natively', async () => {
    const root = mkdtempSync(join(tmpdir(), 'editorial-resources-'));
    try {
      const installed = join(root, 'skill');
      cpSync(COMPONENT_SKILL_URL, installed, { recursive: true });
      const entries: ReturnType<typeof editorialIndex> = JSON.parse(
        readFileSync(join(installed, 'references/editorial/index.json'), 'utf8'),
      );
      const deckDir = join(root, 'deck');
      const document = componentDocument();
      const seed = structuredClone(document.slides.agenda!);
      seed.id = 'seed';
      document.deck.sections = [{ id: 'editorial', name: 'Editorial', slideIds: [seed.id] }];
      mkdirSync(join(deckDir, 'slides'), { recursive: true });
      writeFileSync(join(deckDir, 'deck.json'), JSON.stringify(document.deck));
      writeFileSync(join(deckDir, 'slides', `${seed.id}.json`), JSON.stringify(seed));
      const store = openFileStore({ dir: deckDir });
      const dispatcher = createDispatcher();
      registerStoreActions(dispatcher, { store, lint: lintLists() });
      const context = { author: parseAuthor('agent:editorial-test'), deckDir };
      let after = seed.id;
      for (const entry of entries) {
        const slide = slideSchema.parse(
          JSON.parse(readFileSync(join(installed, entry.slide), 'utf8')),
        );
        const card: ReturnType<typeof editorialCards>[number] = JSON.parse(
          readFileSync(join(installed, entry.card), 'utf8'),
        );
        expect(card.id).toBe(entry.id);
        for (const slot of card.requiredSlots) {
          const block = slideBlocks(slide).find(({ block }) => block.id === slot.block)?.block;
          expect(block).toBeDefined();
          expect(getAt(block, slot.pointer)).toBe(slot.text);
        }
        await dispatcher.dispatch(
          'slide.insert',
          { sectionId: 'editorial', after, slide, baseRevision: await store.revision() },
          context,
        );
        for (const slot of card.requiredSlots) {
          await dispatcher.dispatch(
            'block.set',
            {
              slideId: entry.id,
              blockId: slot.block,
              path: slot.pointer,
              value: 'Approved input',
              baseRevision: await store.revision(),
            },
            context,
          );
        }
        after = slide.id;
      }
      const read = await store.read();
      expect(read.issues).toEqual([]);
      expect(read.document.deck.sections[0]?.slideIds).toEqual([
        seed.id,
        ...entries.map(({ id }) => id),
      ]);
      for (const entry of entries) {
        expect(JSON.stringify(slideBlocks(read.document.slides[entry.id]!))).not.toContain('{{');
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('derives ranked bar widths from actual values without mutating inputs', () => {
    const rows = [
      { label: 'First', value: 60, display: '60', detail: '' },
      { label: 'Second', value: 30, display: '30', detail: '' },
    ] as const;
    const slide = rankedValue(heading, rows, 'Annual value');
    const bars = slideBlocks(slide).filter(({ block }) => block.id.endsWith('-bar'));
    expect(bars.map(({ block }) => block.pos?.w)).toEqual([690, 345]);
    expect(rows[1].value).toBe(30);
    expect(() => rankedValue(heading, [{ ...rows[0], value: NaN }], '')).toThrow();
    expect(() => rankedValue(heading, [{ ...rows[0], value: 0 }], '')).toThrow();
  });

  it('compares ready subsets on the same scale and preserves a true zero', () => {
    const row = {
      label: 'A',
      title: '',
      detail: '',
      total: 80,
      ready: 20,
      totalLabel: '',
      readyLabel: '',
    };
    const slide = routeComparison(heading, [row, { ...row, label: 'B', total: 40, ready: 0 }]);
    const blocks = slideBlocks(slide).map(({ block }) => block);
    expect(blocks.find((block) => block.id === 'route-1-ready-bar')?.pos?.w).toBe(102.5);
    expect(blocks.find((block) => block.id === 'route-2-total-bar')?.pos?.w).toBe(205);
    expect(blocks.find((block) => block.id === 'route-2-ready-bar')).toBeUndefined();
    expect(() => routeComparison(heading, [row, { ...row, ready: 81 }])).toThrow();
  });

  it('derives inclusive timeline intervals and refuses invalid or nonfinite inputs', () => {
    const slide = deliveryTimeline(heading, 12, [{ label: '', start: 2, end: 6, gate: '' }]);
    const bar = slideBlocks(slide).find(({ block }) => block.id === 'work-0-bar')?.block;
    expect(bar?.pos?.x).toBe(537.5);
    expect(bar?.pos?.w).toBe(437.5);
    const accentSlide = deliveryTimeline(heading, 12, [
      { label: '', start: 1, end: 2, gate: '' },
      { label: '', start: 2, end: 6, gate: 'First output' },
    ]);
    const accentLabel = slideBlocks(accentSlide).find(
      ({ block }) => block.id === 'work-1-gate',
    )?.block;
    expect(accentLabel).toMatchObject({ type: 'text', color: 'paper' });
    for (const end of [1, 13, Infinity, 2.5]) {
      expect(() =>
        deliveryTimeline(heading, 12, [{ label: '', start: 2, end, gate: '' }]),
      ).toThrow();
    }
  });
});
