// Native editorial variants of the existing business-value families.
// The component owns geometry, not corporate identity or account facts.
import type { Block } from '../../packages/schema/src/blocks.ts';
import type { Slide } from '../../packages/schema/src/deck.ts';
import { SCHEMA_VERSION } from '../../packages/schema/src/deck.ts';
import { pos, rule, text } from './components.ts';

export type EditorialHeading = {
  id: string;
  section: string;
  title: string;
  subtitle: string;
  source: string;
};

/** Repeated rails use the native theme and optional BrandKit, not a second brand contract. */
export function editorialSlide(heading: EditorialHeading, blocks: Block[]): Slide {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: heading.id,
    title: heading.title,
    kind: 'content',
    layout: { type: 'freeform' },
    slots: {
      main: [
        rule('section-rule', 80, 74, 34, 'accent'),
        text('section', heading.section, pos(130, 58, 1300, 32), 18, 'ink-2', 500),
        {
          ...text('headline', heading.title, pos(80, 104, 1440, 124), 54, 'ink', 500),
          typography: { size: 54, weight: 500, tracking: -0.025, leading: 1.08 },
          valign: 'bottom', // a one-line headline stays next to its subtitle
        },
        text('subtitle', heading.subtitle, pos(80, 240, 1440, 64), 25, 'ink-2'),
        ...blocks,
        text('evidence-source', heading.source, pos(80, 820, 1320, 46), 17, 'ink-2'),
      ],
    },
    notes: heading.source,
  };
}

export type ValueRow = {
  label: string;
  value: number;
  display: string;
  detail: string;
};

/** Bars share a zero origin. Labels stay outside the quantitative marks. */
export function rankedValue(
  heading: EditorialHeading,
  rows: readonly ValueRow[],
  unit: string,
): Slide {
  if (
    rows.length < 1 ||
    rows.length > 6 ||
    rows.some((row) => !Number.isFinite(row.value) || row.value < 0)
  ) {
    throw new RangeError('Ranked value needs one to six finite, nonnegative values.');
  }
  const maximum = Math.max(...rows.map((row) => row.value));
  if (maximum === 0) throw new RangeError('Ranked value needs a positive scale.');
  const blocks: Block[] = [text('unit', unit, pos(620, 320, 900, 28), 18, 'ink-2')];
  const pitch = Math.min(94, 440 / rows.length);
  rows.forEach((row, i) => {
    const y = 365 + i * pitch;
    const group = `value-${i + 1}`;
    blocks.push(
      text(`${group}-label`, row.label, pos(80, y - 9, 500, 35, group), 26, 'ink', 500),
      text(`${group}-detail`, row.detail, pos(80, y + 29, 500, 30, group), 19, 'ink-2'),
      ...(row.value / maximum > 0
        ? [
            {
              id: `${group}-bar`,
              type: 'box' as const,
              fill: i === 0 ? 'accent' : 'ink',
              strokeWidth: 0,
              padding: 0,
              pos: pos(620, y, (row.value / maximum) * 690, 28, group),
            } satisfies Block,
          ]
        : []),
      text(`${group}-amount`, row.display, pos(1340, y - 12, 180, 43, group), 32, 'ink', 500),
    );
  });
  return editorialSlide(heading, blocks);
}

export type RouteRow = {
  label: string;
  title: string;
  detail: string;
  total: number;
  ready: number;
  totalLabel: string;
  readyLabel: string;
  recommended?: boolean;
};

/** Same-scale lane comparison. A zero ready portion has zero width, not a decorative sliver. */
export function routeComparison(heading: EditorialHeading, rows: readonly RouteRow[]): Slide {
  if (
    rows.length < 2 ||
    rows.length > 3 ||
    rows.some(
      (row) =>
        !Number.isFinite(row.total) ||
        !Number.isFinite(row.ready) ||
        row.total <= 0 ||
        row.ready < 0 ||
        row.ready > row.total,
    )
  ) {
    throw new RangeError('Route comparison needs two or three positive totals and valid subsets.');
  }
  const maximum = Math.max(...rows.map((row) => row.total));
  const blocks: Block[] = [];
  rows.forEach((row, i) => {
    const y = 336 + i * 150;
    const group = `route-${i + 1}`;
    blocks.push(
      rule(`${group}-rule`, 80, y, 1440),
      text(`${group}-letter`, row.label, pos(80, y + 18, 74, 72, group), 48, 'ink-2'),
      text(`${group}-title`, row.title, pos(180, y + 22, 660, 45, group), 30, 'ink', 500),
      text(`${group}-detail`, row.detail, pos(180, y + 72, 660, 58, group), 22, 'ink-2'),
      {
        id: `${group}-total-bar`,
        type: 'box',
        fill: row.recommended ? 'accent' : 'hair',
        strokeWidth: 0,
        padding: 0,
        pos: pos(900, y + 72, (row.total / maximum) * 410, 18, group),
      },
      text(`${group}-total`, row.totalLabel, pos(1340, y + 18, 180, 47, group), 36, 'ink', 500),
      text(`${group}-ready`, row.readyLabel, pos(900, y + 100, 620, 30, group), 20, 'ink-2'),
    );
    if (row.ready > 0) {
      blocks.push({
        id: `${group}-ready-bar`,
        type: 'box',
        fill: 'ink',
        strokeWidth: 0,
        padding: 0,
        pos: pos(900, y + 72, (row.ready / maximum) * 410, 18, group),
      });
    }
  });
  return editorialSlide(heading, blocks);
}

export type EvidenceRow = { input: string; observed: string; gate: string };

/** Keeps observed evidence separate from the proof needed for a decision. */
export function evidenceLanes(heading: EditorialHeading, rows: readonly EvidenceRow[]): Slide {
  if (rows.length < 1 || rows.length > 4) {
    throw new RangeError('Evidence lanes needs one to four inputs.');
  }
  const blocks: Block[] = [
    text('input-heading', 'Required input', pos(80, 332, 320, 32), 20, 'ink-2', 500),
    text('observed-heading', 'Evidence on file', pos(440, 332, 490, 32), 20, 'ink-2', 500),
    text('gate-heading', 'Required before build', pos(1010, 332, 510, 32), 20, 'ink-2', 500),
  ];
  rows.forEach((row, i) => {
    const y = 390 + i * 100;
    blocks.push(
      rule(`evidence-${i}-rule`, 80, y - 14, 1440),
      text(`evidence-${i}-input`, row.input, pos(80, y, 320, 74), 27, 'ink', 500),
      text(`evidence-${i}-observed`, row.observed, pos(440, y, 490, 88), 23),
      text(`evidence-${i}-gate`, row.gate, pos(1010, y, 510, 88), 23),
    );
  });
  return editorialSlide(heading, blocks);
}

export type DeliveryRow = {
  label: string;
  start: number;
  end: number;
  gate: string;
};

/** Inclusive intervals on one shared scale. Works for weeks or any numbered period. */
export function deliveryTimeline(
  heading: EditorialHeading,
  periods: number,
  rows: readonly DeliveryRow[],
): Slide {
  if (
    !Number.isInteger(periods) ||
    periods < 2 ||
    periods > 18 ||
    rows.length < 1 ||
    rows.length > 5 ||
    rows.some(
      (row) =>
        !Number.isInteger(row.start) ||
        !Number.isInteger(row.end) ||
        row.start < 1 ||
        row.end < row.start ||
        row.end > periods,
    )
  ) {
    throw new RangeError(
      'Timeline needs valid inclusive intervals within two to eighteen periods.',
    );
  }
  const left = 450;
  const width = 1050;
  const step = width / periods;
  const pitch = Math.min(110, 396 / rows.length);
  const blocks: Block[] = [];
  for (let i = 0; i <= periods; i++) {
    const x = left + i * step;
    blocks.push({
      id: `period-${i}-rule`,
      type: 'rule',
      orientation: 'vertical',
      color: 'hair',
      pos: pos(x, 374, 1, 396),
    });
    if (i < periods) {
      blocks.push(
        text(`period-${i + 1}`, String(i + 1).padStart(2, '0'), pos(x, 330, step, 32), 20, 'ink-2'),
      );
    }
  }
  rows.forEach((row, i) => {
    const y = 374 + i * pitch + (pitch - 46) / 2;
    blocks.push(
      text(`work-${i}-name`, row.label, pos(80, y + 6, 340, 40), 27, 'ink', 500),
      {
        id: `work-${i}-bar`,
        type: 'box',
        fill: 'blue',
        strokeWidth: 0,
        padding: 0,
        pos: pos(left + (row.start - 1) * step, y, (row.end - row.start + 1) * step, 46),
      },
      text(
        `work-${i}-gate`,
        row.gate,
        pos(left + (row.start - 1) * step + 14, y + 10, (row.end - row.start + 1) * step - 28, 28),
        19,
        'paper',
        500,
      ),
    );
  });
  return editorialSlide(heading, blocks);
}
