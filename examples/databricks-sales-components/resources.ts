// Agent-facing resource metadata. Native document and action contracts remain with schema.
import { blockTextPaths } from '../../packages/schema/src/catalog.ts';
import type { Slide } from '../../packages/schema/src/deck.ts';
import { slideBlocks } from '../../packages/schema/src/deck.ts';
import { getAt } from '../../packages/schema/src/pointer.ts';
import catalog from './catalog.json' with { type: 'json' };

export const COMPONENT_SKILL = 'dbx-slides-business-value';
export const COMPONENT_SKILL_URL = new URL(`../../skills/${COMPONENT_SKILL}/`, import.meta.url);

/** A prompt is addressed by block and pointer, never by its possibly repeated wording. */
export function componentSlots(slide: Slide) {
  return slideBlocks(slide).flatMap(({ block, slot }) =>
    blockTextPaths(block).flatMap((pointer) => {
      const value = getAt(block, pointer);
      return typeof value === 'string' && value.includes('{{')
        ? [{ block: block.id, slot, pointer, text: value }]
        : [];
    }),
  );
}

const DATA_EDITS: Readonly<Record<string, readonly string[]>> = {
  'cost-bridge': [
    'Replace the indexed baseline, changes and proposed total, not just their labels.',
    'Recompute bar geometry from the actual cumulative costs. Include transition costs.',
    'Use cumulative endpoints on one scale, including positive costs and negative savings. If geometry cannot be recomputed, choose evidence-table instead.',
  ],
  'benchmark-chart': [
    'Use chart.setData for benchmark categories and series. Replace every indexed example value.',
    'State equal workloads, units, direction, period, configuration and denominator.',
  ],
  'phased-plan': [
    'Compute each workstream bar position and width from dated intervals on one common scale.',
    'Update phase headings, exit gates, owners and dates together. Existing widths are not durations.',
  ],
  'capacity-allocation': [
    'Set native allocation table values and the total using the same unit and period.',
    'Verify that the sum of allocations equals the total; document excluded capacity.',
  ],
  'query-evidence': [
    'Replace both query text and the native result table with reviewed evidence from the same execution.',
    'Include filters, unit, grain, query version and execution time.',
  ],
  'use-case-matrix': [
    'Place each use case using stated value and feasibility criteria, not decorative positions.',
    'Value increases upward and feasibility increases rightward.',
  ],
  'reference-architecture': [
    'Update source, ingestion, refinement, serving and shared-control labels from the target architecture.',
    'Move native connectors with their nodes; do not imply an unverified product integration.',
  ],
  'semantic-model': [
    'Replace entity names, keys, grain, cardinality and ownership together.',
    'This composition is a linear relation chain, not a cardinality-aware ERD.',
  ],
  'quality-gate-flow': [
    'State input/output contracts and a failure, notification and recovery branch.',
  ],
  'lineage-chain': [
    'Trace one supported business definition through curated objects to source records.',
  ],
};

/** The compact index is for selection; load only the chosen card and native slide. */
export function componentIndex() {
  return catalog.components.map((component) => ({
    id: component.id,
    name: component.name,
    description: component.useWhen,
    rank: component.rank,
    card: `references/components/${component.id}.json`,
    slide: `assets/slides/${component.id}.json`,
  }));
}

/** Static content description, not an executable tool or a second action input schema. */
export function componentCard(slide: Slide) {
  const component = catalog.components.find((entry) => entry.id === slide.id);
  if (!component) throw new Error(`No catalog entry for ${slide.id}`);
  return {
    id: component.id,
    name: component.name,
    description: component.useWhen,
    slide: `assets/slides/${component.id}.json`,
    caution: component.caution,
    requiredSlots: componentSlots(slide),
    dataEdits: DATA_EDITS[component.id] ?? [],
    authoringNotes: slide.notes,
  };
}
