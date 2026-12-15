import { deliveryTimeline, evidenceLanes, rankedValue, routeComparison } from './editorial.ts';
import type { EditorialHeading } from './editorial.ts';
import { componentSlots } from './resources.ts';

const heading = (id: string): EditorialHeading => ({
  id,
  section: '{{section}}',
  title: '{{decision headline}}',
  subtitle: '{{scope and qualification}}',
  source: '{{source, period and evidence limits}}',
});

/** Geometry values here are instructional. The card requires replacing data and marks together. */
export function editorialResources() {
  return [
    {
      family: 'benchmark-chart',
      name: 'Ranked value exhibit',
      dataEdits: 'Recompute every bar from approved values on one zero-based scale.',
      slide: rankedValue(
        heading('editorial-ranked-value'),
        [3, 2, 1].map((value, i) => ({
          label: `{{option ${i + 1}}}`,
          detail: '{{dependency or scope}}',
          value,
          display: '{{value and unit}}',
        })),
        '{{unit and period}}',
      ),
    },
    {
      family: 'use-case-matrix',
      name: 'Route comparison',
      dataEdits:
        'Recompute total and ready-subset widths on the same scale. Ready must not exceed total. Preserve a true zero.',
      slide: routeComparison(
        heading('editorial-route-comparison'),
        [3, 2, 1].map((total, i) => ({
          label: String.fromCharCode(65 + i),
          title: '{{route name}}',
          detail: '{{trade-off and prerequisite}}',
          total,
          ready: i === 2 ? 0 : 1,
          totalLabel: '{{total}}',
          readyLabel: '{{ready subset and evidence date}}',
          recommended: i === 2,
        })),
      ),
    },
    {
      family: 'readiness-gate',
      name: 'Evidence and build gates',
      dataEdits:
        'Distinguish discovery, inspected metadata, successful reads and current operational acceptance. An access denial is principal-specific.',
      slide: evidenceLanes(
        heading('editorial-evidence-lanes'),
        Array.from({ length: 4 }, () => ({
          input: '{{input}}',
          observed: '{{observed evidence and date}}',
          gate: '{{missing proof and accountable owner}}',
        })),
      ),
    },
    {
      family: 'phased-plan',
      name: 'Delivery timeline',
      dataEdits:
        'Replace inclusive start/end periods and recompute bars. Source the plan horizon, milestones and gate labels.',
      slide: deliveryTimeline(heading('editorial-delivery-timeline'), 12, [
        { label: '{{align}}', start: 1, end: 2, gate: '{{scope gate}}' },
        { label: '{{build}}', start: 2, end: 6, gate: '{{first output}}' },
        { label: '{{test}}', start: 7, end: 9, gate: '{{test results}}' },
        { label: '{{decide}}', start: 10, end: 12, gate: '{{decision}}' },
      ]),
    },
  ];
}

export function editorialIndex() {
  return editorialResources().map(({ family, name, slide }) => ({
    id: slide.id,
    family,
    name,
    card: `references/editorial/${slide.id}.json`,
    slide: `assets/slides/${slide.id}.json`,
  }));
}

export function editorialCards() {
  return editorialResources().map(({ family, name, slide, dataEdits }) => ({
    id: slide.id,
    family,
    name,
    requiredSlots: componentSlots(slide),
    dataEdits,
    authoringNotes:
      'Native 1600 by 900 composition. Inherits the target theme and brand. Replace every slot, including repeated inputs. These are editorial variants of existing families, not additional ranked families.',
  }));
}
