// The neutral starter templates are assembled from the business-value slide components, so a
// layout has one source. Run `bun scripts/build-templates.ts` after changing a component they
// use; prepare-runtime.test.ts checks the committed templates against this output.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Block } from '@turboslide/schema/blocks';
import { contentSlideSchema } from '@turboslide/schema/deck';

import { readTemplate, writeTemplateIndex } from '../packages/store/src/templates.ts';

const root = resolve(import.meta.dir, '..');
const components = join(root, 'skills/dbx-slides-business-value/assets/slides');
const STAMP = '2026-12-29T00:00:00.000Z';

export const STARTER_TEMPLATES = [
  {
    id: 'executive-brief',
    name: 'Executive brief',
    description:
      'A six slide decision brief: cover, summary, value drivers, scorecard, delivery plan and decision.',
    slides: [
      ['cover', 'cover', 'Cover'],
      ['summary', 'executive-summary', 'Executive summary'],
      ['value', 'value-pillars', 'Value drivers'],
      ['scorecard', 'proof-scorecard', 'Scorecard'],
      ['plan', 'phased-plan', 'Delivery plan'],
      ['decision', 'decision-close', 'Decision'],
    ],
  },
  {
    id: 'project-proposal',
    name: 'Project proposal',
    description:
      'A six slide proposal: cover, agenda, current and proposed state, value drivers, milestones and next step.',
    slides: [
      ['cover', 'cover', 'Cover'],
      ['agenda', 'agenda', 'Agenda'],
      ['change', 'before-after', 'Current and proposed state'],
      ['value', 'value-pillars', 'Value drivers'],
      ['milestones', 'milestone-journey', 'Milestones'],
      ['decision', 'decision-close', 'Next step'],
    ],
  },
  {
    id: 'business-review',
    name: 'Business review',
    description: 'A six slide review: cover, agenda, outcomes, scorecard, ownership and next step.',
    slides: [
      ['cover', 'cover', 'Cover'],
      ['agenda', 'agenda', 'Agenda'],
      ['outcomes', 'outcome-triptych', 'Outcomes'],
      ['scorecard', 'proof-scorecard', 'Scorecard'],
      ['ownership', 'ownership-matrix', 'Ownership'],
      ['decision', 'decision-close', 'Next step'],
    ],
  },
] as const;

/** Component wording that names one use of the layout, restated for a general template. */
const WORDING: Record<string, Record<string, string>> = {
  'proof-scorecard': {
    kicker: 'Scorecard',
    'test-conditions': '{{what the results mean and what happens next}}',
  },
  'milestone-journey': { kicker: 'Milestones' },
  'ownership-matrix': { kicker: 'Ownership' },
};
const OWNERSHIP_ROWS = [
  ['Workstream', 'Owner', 'Deliverable', 'Due'],
  ...[1, 2, 3, 4].map((n) => [`{{workstream ${n}}}`, '{{owner}}', '{{deliverable}}', '{{date}}']),
];

/** A solid area in the deck's primary colour, so a brand kit recolours it. No text sits on it. */
const primary = (id: string, x: number, y: number, w: number, h: number) => ({
  id,
  type: 'box',
  fill: 'blue',
  strokeWidth: 0,
  pos: { x, y, w, h },
});

/** One component as a template slide: general wording plus the shared primary colour motif. */
function dress(component: string, blocks: Block[]) {
  const wording = WORDING[component] ?? {};
  const slots = blocks
    // an agenda and a closing request cite no evidence
    .filter(
      ({ id }) => id !== 'evidence-source' || !['agenda', 'decision-close'].includes(component),
    )
    .map((block) => {
      if (block.id in wording) return { ...block, text: wording[block.id] };
      if (component === 'ownership-matrix' && block.type === 'table')
        return {
          ...block,
          rows: block.rows.map((row, index) => ({ ...row, cells: OWNERSHIP_ROWS[index] })),
        };
      if (component === 'cover' && block.type === 'text')
        return { ...block, pos: { ...block.pos, w: 850 } };
      return block;
    });
  if (component === 'cover') return [primary('cover-panel', 1088, 0, 512, 900), ...slots];
  return [primary('edge', 0, 0, 24, 900), ...slots];
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** Every file of the starter templates, by path under decks/templates. */
export function starterTemplateFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const template of STARTER_TEMPLATES) {
    const slideIds: string[] = [];
    for (const [id, component, title] of template.slides) {
      const slide = contentSlideSchema.parse(
        JSON.parse(readFileSync(join(components, `${component}.json`), 'utf8')),
      );
      if (!slide.slots.main) throw new Error(`${component} needs a main slot`);
      slideIds.push(id);
      files[`${template.id}/slides/${id}.json`] = json({
        ...slide,
        id,
        title,
        slots: { main: dress(component, slide.slots.main) },
        notes: 'Replace every {{slot}} with approved content before presenting.',
      });
    }
    files[`${template.id}/deck.json`] = json({
      schemaVersion: 1,
      id: template.id,
      title: template.name,
      theme: 'simple',
      defaults: { appearance: 'light' },
      sections: [{ id: 'deck', name: 'Deck', slideIds }],
      assets: {},
      revision: 0,
      createdAt: STAMP,
      updatedAt: STAMP,
    });
    files[`${template.id}/template.json`] = json({
      schemaVersion: 1,
      id: template.id,
      name: template.name,
      description: template.description,
      theme: 'simple',
      category: 'work',
      cover: 'cover',
      appearance: 'light',
      deck: 'deck.json',
      slides: 'slides',
      assets: 'assets',
      sections: [{ id: 'deck', name: 'Deck', slides: slideIds.length }],
      archetypes: [],
    });
  }
  return files;
}

function writeStarters(decks: string) {
  for (const [path, content] of Object.entries(starterTemplateFiles())) {
    const file = join(decks, 'templates', path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}

/** Copy only Blank's native document. Its checkout metadata names the upstream deployment. */
export function packageTemplates(decks: string) {
  const blank = join(decks, 'templates/blank');
  mkdirSync(join(blank, 'slides'), { recursive: true });
  for (const path of ['deck.json', 'slides/title.json'])
    cpSync(join(root, 'decks/templates/blank', path), join(blank, path));
  const record = readTemplate(join(root, 'decks/templates/blank')).record;
  delete record.brand;
  record.description = 'One title slide with empty placeholders in the Simple theme.';
  writeFileSync(join(blank, 'template.json'), json(record));
  writeStarters(decks);
  writeTemplateIndex(decks);
}

if (import.meta.main) {
  const decks = join(root, 'decks');
  writeStarters(decks);
  writeTemplateIndex(decks);
}
