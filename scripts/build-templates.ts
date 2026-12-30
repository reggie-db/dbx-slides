// The neutral starter templates are assembled from the business-value slide components, so a
// layout has one source. Run `bun scripts/build-templates.ts` after changing a component they
// use; prepare-runtime.test.ts checks the committed templates against this output.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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
      'A six slide decision brief: cover, main claim, current and proposed state, scorecard, roadmap and decision.',
    slides: [
      ['cover', 'editorial-opening-cover', 'Cover'],
      ['claim', 'editorial-color-statement', 'Main claim'],
      ['change', 'editorial-focus-comparison', 'Current and proposed state'],
      ['scorecard', 'editorial-metric-mosaic', 'Scorecard'],
      ['roadmap', 'editorial-color-roadmap', 'Roadmap'],
      ['decision', 'editorial-split-close', 'Decision'],
    ],
  },
  {
    id: 'project-proposal',
    name: 'Project proposal',
    description:
      'A six slide proposal: cover, the number that matters, picture story, budget, delivery timeline and next step.',
    slides: [
      ['cover', 'editorial-opening-cover', 'Cover'],
      ['problem', 'editorial-hero-figure', 'The number that matters'],
      ['proposal', 'editorial-picture-story', 'Proposal'],
      ['budget', 'editorial-share-breakdown', 'Budget'],
      ['timeline', 'editorial-delivery-timeline', 'Delivery timeline'],
      ['decision', 'editorial-split-close', 'Next step'],
    ],
  },
  {
    id: 'business-review',
    name: 'Business review',
    description:
      'A six slide review: cover, main result, trend, value waterfall, priorities and next step.',
    slides: [
      ['cover', 'editorial-opening-cover', 'Cover'],
      ['result', 'editorial-color-statement', 'Main result'],
      ['trend', 'editorial-chart-insight', 'Trend'],
      ['value', 'editorial-value-waterfall', 'What changed'],
      ['priorities', 'editorial-priority-map', 'Priorities'],
      ['decision', 'editorial-split-close', 'Next step'],
    ],
  },
] as const;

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
      slideIds.push(id);
      files[`${template.id}/slides/${id}.json`] = json({
        ...slide,
        id,
        title,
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
