// Room-scale editorial layouts: color fields, large figures and asymmetric evidence pages.
// Text only sits on `blue` (the brand primary), `plate` or the page, never on `accent`, because a
// brand's accent has no guaranteed contrast with either text color.
import type { Block, TextBlock } from '../../packages/schema/src/blocks.ts';
import type { Color } from '../../packages/schema/src/color.ts';
import type { Slide } from '../../packages/schema/src/deck.ts';
import { SCHEMA_VERSION } from '../../packages/schema/src/deck.ts';
import type { Position } from '../../packages/schema/src/position.ts';
import { pos, rule, text } from './components.ts';
import { editorialSlide } from './editorial.ts';
import type { EditorialHeading } from './editorial.ts';

const LEFT = 80;
const RIGHT = 1520;

function field(id: string, box: Position, fill: Color): Block {
  return { id, type: 'box', fill, strokeWidth: 0, radius: 0, padding: 0, pos: box };
}

function line(id: string, x: number, y: number, w: number, color: Color = 'hair'): Block {
  return { id, type: 'rule', orientation: 'horizontal', weight: 1, color, pos: pos(x, y, w, 1) };
}

function dot(id: string, box: Position, fill: Color, stroke: Color = fill): Block {
  return { id, type: 'shape', shape: 'ellipse', fill, stroke, width: 3, pos: box };
}

/** Large type is set tight, as in the reference compositions. */
function display(
  id: string,
  value: string,
  box: Position,
  size: number,
  color: Color = 'ink',
): TextBlock {
  return {
    ...text(id, value, box, size, color, 500),
    typography: { size, weight: 500, tracking: -0.03, leading: size > 100 ? 1 : 1.08 },
  };
}

function eyebrow(heading: EditorialHeading, x: number, color: Color, w = 640): Block[] {
  return [
    rule('section-rule', x, 86, 34, color),
    text('section', heading.section, pos(x + 50, 70, w - 50, 32), 20, color, 500),
  ];
}

/** A slide that draws its own frame, for a color field or a full-height image. */
function openSlide(heading: EditorialHeading, blocks: Block[], background?: Color): Slide {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: heading.id,
    title: heading.title,
    kind: 'content',
    layout: { type: 'freeform' },
    ...(background ? { background: { color: background } } : {}),
    slots: { main: blocks },
    notes: heading.source,
  };
}

export function openingCover(heading: EditorialHeading): Slide {
  return openSlide(
    heading,
    [
      field('image-panel', pos(960, 0, 640, 900), 'accent'),
      ...eyebrow(heading, LEFT, 'paper'),
      display('headline', heading.title, pos(LEFT, 250, 800, 400), 88, 'paper'),
      line('meta-rule', LEFT, 716, 800, 'paper'),
      text('subtitle', heading.subtitle, pos(LEFT, 742, 500, 76), 26, 'paper'),
      text('date', '{{date}}', pos(620, 742, 260, 38), 26, 'paper', 500),
    ],
    'blue',
  );
}

export function colorStatement(heading: EditorialHeading): Slide {
  return openSlide(
    heading,
    [
      ...eyebrow(heading, LEFT, 'paper'),
      display('headline', heading.title, pos(LEFT, 190, 1260, 330), 92, 'paper'),
      ...[0, 1, 2].flatMap((i) => {
        const x = LEFT + i * 490;
        return [
          line(`support-${i + 1}-rule`, x, 610, 460, 'paper'),
          text(
            `support-${i + 1}-label`,
            `{{support ${i + 1}}}`,
            pos(x, 634, 460, 44),
            32,
            'paper',
            500,
          ),
          text(
            `support-${i + 1}-detail`,
            '{{one supporting fact}}',
            pos(x, 688, 440, 100),
            25,
            'paper',
          ),
        ];
      }),
    ],
    'blue',
  );
}

export function heroFigure(heading: EditorialHeading): Slide {
  return openSlide(heading, [
    ...eyebrow(heading, LEFT, 'ink-2'),
    display('headline', heading.title, pos(LEFT, 124, 1440, 66), 54),
    display('hero-value', '{{value}}', pos(LEFT - 12, 240, 720, 270), 250, 'blue'),
    text('hero-unit', '{{unit and meaning}}', pos(LEFT, 530, 640, 84), 32),
    line('hero-rule', LEFT, 650, 640, 'ink'),
    ...[0, 1].flatMap((i) => [
      display(`fact-${i + 1}-value`, '{{value}}', pos(LEFT + i * 330, 676, 310, 66), 56),
      text(
        `fact-${i + 1}-label`,
        '{{supporting measure}}',
        pos(LEFT + i * 330, 750, 310, 36),
        23,
        'ink-2',
      ),
    ]),
    {
      ...display('claim', '{{what the figure means}}', pos(860, 256, 660, 156), 44),
      valign: 'bottom',
    },
    text('claim-detail', '{{evidence and scope}}', pos(860, 424, 660, 72), 26, 'ink-2'),
    ...[0, 1, 2].flatMap((i) => [
      line(`row-${i + 1}-rule`, 860, 530 + i * 88, 660),
      text(
        `row-${i + 1}-label`,
        `{{label ${i + 1}}}`,
        pos(860, 554 + i * 88, 190, 40),
        26,
        'blue',
        500,
      ),
      text(`row-${i + 1}-detail`, '{{detail}}', pos(1060, 554 + i * 88, 460, 40), 26),
    ]),
    text('evidence-source', heading.source, pos(LEFT, 820, 1320, 34), 18, 'ink-2'),
  ]);
}

export function priorityMap(heading: EditorialHeading): Slide {
  const [x, y, w, h] = [LEFT, 340, 860, 430];
  const points = [
    { x: 0.2, y: 0.24, color: 'accent' },
    { x: 0.7, y: 0.3, color: 'blue' },
    { x: 0.62, y: 0.78, color: 'ink-2' },
  ] as const;
  return editorialSlide(heading, [
    field('map-focus', pos(x, y, w / 2, h / 2), 'plate'),
    line('map-top', x, y, w),
    line('map-middle', x, y + h / 2, w),
    line('map-bottom', x, y + h, w, 'ink'),
    ...[0, 0.5, 1].map((part, i) => ({
      id: `map-column-${i}`,
      type: 'rule' as const,
      orientation: 'vertical' as const,
      color: 'hair' as const,
      pos: pos(x + part * w, y, 1, h),
    })),
    text('axis-y', '{{higher on this measure}}', pos(x, y - 34, 500, 28), 20, 'ink-2'),
    text('axis-x-low', '{{lower on this measure}}', pos(x, y + h + 10, 400, 28), 20, 'ink-2'),
    {
      ...text(
        'axis-x-high',
        '{{higher on this measure}}',
        pos(x + 460, y + h + 10, 400, 28),
        20,
        'ink-2',
      ),
      typography: { size: 20, weight: 400, leading: 1.25, align: 'right' },
    },
    ...points.flatMap((point, i): Block[] => {
      const cx = x + point.x * w;
      const cy = y + point.y * h;
      const group = `point-${i + 1}`;
      return [
        dot(`${group}-dot`, pos(cx - 13, cy - 13, 26, 26, group), point.color),
        text(
          `${group}-label`,
          `{{option ${i + 1}}}`,
          pos(cx + 26, cy - 19, 230, 38, group),
          26,
          'ink',
          500,
        ),
      ];
    }),
    rule('takeaway-rule', 1020, 340, 500, 'accent'),
    display('takeaway', '{{where to start}}', pos(1020, 366, 500, 104), 44),
    text('takeaway-detail', '{{why this option comes first}}', pos(1020, 492, 500, 180), 26),
    line('next-rule', 1020, 700, 500),
    text('next', '{{when to revisit}}', pos(1020, 720, 500, 40), 26, 'blue', 500),
  ]);
}

export function chartInsight(heading: EditorialHeading): Slide {
  return openSlide(heading, [
    field('insight-field', pos(1080, 0, 520, 900), 'blue'),
    ...eyebrow(heading, LEFT, 'ink-2', 920),
    { ...display('headline', heading.title, pos(LEFT, 120, 920, 126), 54), valign: 'bottom' },
    text('subtitle', heading.subtitle, pos(LEFT, 258, 920, 40), 25, 'ink-2'),
    {
      id: 'chart',
      type: 'chart',
      kind: 'column',
      categories: ['Period 1', 'Period 2', 'Period 3', 'Period 4'],
      series: [{ name: 'Measure', values: [1, 2, 3, 4], color: 'blue' }],
      legend: 'none',
      labels: true,
      numberFormat: 'plain',
      pos: pos(LEFT, 330, 920, 450),
    },
    text('latest-label', '{{latest measure}}', pos(1140, 250, 400, 34), 24, 'paper'),
    display('latest-value', '{{value}}', pos(1140, 290, 420, 120), 100, 'paper'),
    line('insight-rule', 1140, 440, 400, 'paper'),
    text('change-label', '{{change and period}}', pos(1140, 466, 400, 34), 24, 'paper'),
    display('change-value', '{{change}}', pos(1140, 504, 400, 78), 62, 'paper'),
    text('implication', '{{what the change supports}}', pos(1140, 624, 400, 150), 28, 'paper', 500),
    text('evidence-source', heading.source, pos(LEFT, 820, 920, 34), 18, 'ink-2'),
  ]);
}

/** A color band over three to five columns, for owners, risks or parallel work. */
export function bandColumns(heading: EditorialHeading, count: number): Slide {
  if (!Number.isInteger(count) || count < 3 || count > 5)
    throw new RangeError('Band columns needs three to five columns.');
  const gap = 32;
  const w = (RIGHT - LEFT - gap * (count - 1)) / count;
  return openSlide(heading, [
    field('band', pos(0, 0, 1600, 340), 'blue'),
    ...eyebrow(heading, LEFT, 'paper', 1200),
    {
      ...display('headline', heading.title, pos(LEFT, 118, 1440, 126), 58, 'paper'),
      valign: 'bottom',
    },
    text('subtitle', heading.subtitle, pos(LEFT, 258, 1440, 40), 25, 'paper'),
    ...Array.from({ length: count }, (_, i): Block[] => {
      const x = LEFT + i * (w + gap);
      const group = `column-${i + 1}`;
      return [
        display(`${group}-number`, `0${i + 1}`, pos(x, 384, w, 70, group), 60, 'blue'),
        line(`${group}-rule`, x, 470, w, 'ink'),
        text(`${group}-title`, `{{item ${i + 1}}}`, pos(x, 490, w, 80, group), 30, 'ink', 500),
        text(`${group}-detail`, '{{action or response}}', pos(x, 582, w, 130, group), 25),
        text(`${group}-owner-label`, '{{owner label}}', pos(x, 726, w, 28, group), 20, 'ink-2'),
        text(`${group}-owner`, '{{owner}}', pos(x, 754, w, 40, group), 26, 'blue', 500),
      ];
    }).flat(),
    text('evidence-source', heading.source, pos(LEFT, 820, 1320, 34), 18, 'ink-2'),
  ]);
}

export function metricMosaic(heading: EditorialHeading): Slide {
  return editorialSlide(
    heading,
    [0, 1, 2, 3].flatMap((i) => {
      const focus = i === 1;
      const x = LEFT + (i % 2) * 720;
      const y = 326 + Math.floor(i / 2) * 236;
      const group = `metric-${i + 1}`;
      return [
        field(`${group}-cell`, pos(x, y, 720, 236, group), focus ? 'blue' : 'plate'),
        text(
          `${group}-label`,
          `{{measure ${i + 1}}}`,
          pos(x + 32, y + 24, 650, 36, group),
          25,
          focus ? 'paper' : 'ink-2',
          500,
        ),
        display(
          `${group}-value`,
          '{{value}}',
          pos(x + 32, y + 66, 390, 96, group),
          84,
          focus ? 'paper' : 'ink',
        ),
        text(
          `${group}-baseline`,
          '{{baseline}}',
          pos(x + 440, y + 98, 250, 62, group),
          23,
          focus ? 'paper' : 'ink-2',
        ),
        text(
          `${group}-method`,
          '{{how it is measured}}',
          pos(x + 32, y + 180, 650, 34, group),
          23,
          focus ? 'paper' : 'ink',
        ),
      ];
    }),
  );
}

export type WaterfallStep = { label: string; value: number; display: string };

/** First and last bars start at zero. Each change begins at the previous cumulative endpoint. */
export function valueWaterfall(
  heading: EditorialHeading,
  start: WaterfallStep,
  changes: readonly WaterfallStep[],
  endLabel: { label: string; display: string },
): Slide {
  const totals = [start.value];
  for (const change of changes) totals.push(totals.at(-1)! + change.value);
  if (
    changes.length < 1 ||
    changes.length > 5 ||
    totals.some((total) => !Number.isFinite(total) || total < 0) ||
    Math.max(...totals) === 0
  )
    throw new RangeError(
      'A waterfall needs one to five finite changes and nonnegative running totals.',
    );
  const [base, height] = [730, 350];
  const maximum = Math.max(...totals);
  const step = (RIGHT - LEFT) / (changes.length + 2);
  const at = (value: number) => base - (value / maximum) * height;
  const bars = [
    { ...start, from: 0, to: start.value, fill: 'blue' as const },
    ...changes.map((change, i) => ({
      ...change,
      from: totals[i]!,
      to: totals[i + 1]!,
      fill: 'edge' as const,
    })),
    { ...endLabel, from: 0, to: totals.at(-1)!, fill: 'accent' as const },
  ];
  return editorialSlide(heading, [
    line('waterfall-base', LEFT, base, RIGHT - LEFT, 'ink'),
    ...bars.flatMap((bar, i) => {
      const x = LEFT + i * step;
      const top = at(Math.max(bar.from, bar.to));
      const group = `step-${i + 1}`;
      const label = (id: string, value: string, y: number, size: number, h: number) => ({
        ...text(id, value, pos(x, y, step - 24, h, group), size, 'ink', 500),
        typography: { size, weight: 500 as const, leading: 1.2, align: 'center' as const },
      });
      return [
        field(
          `${group}-bar`,
          pos(x, top, step - 24, at(Math.min(bar.from, bar.to)) - top, group),
          bar.fill,
        ),
        ...(i < bars.length - 1
          ? [line(`${group}-link`, x + step - 24, at(bar.to), 24, 'ink-2')]
          : []),
        label(`${group}-value`, bar.display, top - 48, 32, 42),
        label(`${group}-label`, bar.label, base + 14, 23, 60),
      ];
    }),
  ]);
}

export function colorRoadmap(heading: EditorialHeading): Slide {
  return openSlide(
    heading,
    [
      ...eyebrow(heading, LEFT, 'paper'),
      display('headline', heading.title, pos(LEFT, 124, 1440, 70), 58, 'paper'),
      text('subtitle', heading.subtitle, pos(LEFT, 206, 1440, 40), 26, 'paper'),
      line('path', LEFT, 432, 1440, 'paper'),
      ...[0, 1, 2].flatMap((i): Block[] => {
        const x = LEFT + i * 490;
        const group = `phase-${i + 1}`;
        return [
          display(`${group}-date`, `{{date ${i + 1}}}`, pos(x, 316, 440, 86, group), 72, 'paper'),
          dot(`${group}-dot`, pos(x, 420, 26, 26, group), i === 0 ? 'accent' : 'paper', 'paper'),
          text(
            `${group}-title`,
            `{{phase ${i + 1}}}`,
            pos(x, 474, 440, 46, group),
            34,
            'paper',
            500,
          ),
          text(
            `${group}-detail`,
            '{{work in this phase}}',
            pos(x, 534, 430, 140, group),
            25,
            'paper',
          ),
          line(`${group}-gate-rule`, x, 706, 440, 'paper'),
          text(`${group}-gate`, '{{exit gate}}', pos(x, 726, 440, 72, group), 25, 'paper', 500),
        ];
      }),
    ],
    'blue',
  );
}

export function focusTable(heading: EditorialHeading): Slide {
  const columns = [
    { id: 'item', x: LEFT, w: 430 },
    { id: 'today', x: 540, w: 420 },
    { id: 'focus', x: 1028, w: 460 },
  ];
  return editorialSlide(heading, [
    field('focus-column', pos(1000, 320, 520, 470), 'blue'),
    rule('focus-rule', 1000, 320, 520, 'accent'),
    ...columns.map(({ id, x, w }) =>
      text(
        `${id}-heading`,
        `{{${id === 'item' ? 'comparison' : id === 'today' ? 'current state' : 'proposed state'}}}`,
        pos(x, 340, w, 34),
        23,
        id === 'focus' ? 'paper' : 'ink-2',
        500,
      ),
    ),
    ...[0, 1, 2, 3].flatMap((i) => {
      const y = 390 + i * 100;
      return [
        line(`row-${i + 1}-rule`, LEFT, y, 890, i ? 'hair' : 'ink'),
        text(`row-${i + 1}-item`, `{{item ${i + 1}}}`, pos(LEFT, y + 18, 430, 70), 28, 'ink', 500),
        text(`row-${i + 1}-today`, '{{current}}', pos(540, y + 18, 420, 72), 25, 'ink-2'),
        text(`row-${i + 1}-focus`, '{{proposed}}', pos(1028, y + 18, 460, 72), 25, 'paper', 500),
      ];
    }),
  ]);
}

export function imageStory(heading: EditorialHeading): Slide {
  return openSlide(heading, [
    field('image-panel', pos(0, 0, 680, 900), 'blue'),
    ...eyebrow(heading, 760, 'ink-2', 760),
    { ...display('headline', heading.title, pos(760, 130, 760, 206), 58), valign: 'bottom' },
    ...[0, 1, 2].flatMap((i) => {
      const y = 372 + i * 138;
      return [
        line(`point-${i + 1}-rule`, 760, y, 760, i ? 'hair' : 'ink'),
        display(`point-${i + 1}-number`, `0${i + 1}`, pos(760, y + 24, 90, 50), 40, 'blue'),
        text(
          `point-${i + 1}-label`,
          `{{point ${i + 1}}}`,
          pos(870, y + 22, 650, 42),
          30,
          'ink',
          500,
        ),
        text(
          `point-${i + 1}-detail`,
          '{{what the audience should know}}',
          pos(870, y + 66, 650, 64),
          24,
          'ink-2',
        ),
      ];
    }),
    text('evidence-source', heading.source, pos(760, 820, 700, 34), 18, 'ink-2'),
  ]);
}

export type Share = { label: string; value: number; display: string };

/** The bar and rows show the same parts, so they must sum to the stated total. */
export function shareBreakdown(
  heading: EditorialHeading,
  total: string,
  unit: string,
  shares: readonly Share[],
): Slide {
  const sum = shares.reduce((n, share) => n + share.value, 0);
  if (
    shares.length < 2 ||
    shares.length > 4 ||
    shares.some(({ value }) => !Number.isFinite(value) || value <= 0)
  )
    throw new RangeError('A breakdown needs two to four finite, positive parts.');
  const colors: Color[] = ['blue', 'accent', 'ink-2', 'hair'];
  let x = LEFT;
  return editorialSlide(heading, [
    display('total', total, pos(LEFT - 10, 316, 700, 240), 220, 'blue'),
    text('total-unit', unit, pos(LEFT, 566, 640, 80), 30),
    ...shares.flatMap((share, i) => {
      const y = 330 + i * 84;
      const w = (share.value / sum) * (RIGHT - LEFT);
      const group = `share-${i + 1}`;
      const blocks: Block[] = [
        field(`${group}-key`, pos(860, y + 10, 20, 20, group), colors[i]!),
        text(`${group}-label`, share.label, pos(904, y, 420, 42, group), 29, 'ink', 500),
        {
          ...text(
            `${group}-value`,
            share.display,
            pos(1330, y - 6, 190, 50, group),
            38,
            'ink',
            500,
          ),
          typography: { size: 38, weight: 500, leading: 1.2, align: 'right' },
        },
        line(`${group}-rule`, 860, y + 62, 660),
        field(`${group}-bar`, pos(x, 690, w, 62), colors[i]!),
      ];
      x += w;
      return blocks;
    }),
  ]);
}

export function splitClose(heading: EditorialHeading): Slide {
  return openSlide(heading, [
    field('close-field', pos(0, 0, 820, 900), 'blue'),
    field('close-accent', pos(820, 0, 16, 900), 'accent'),
    ...eyebrow(heading, LEFT, 'paper'),
    display('headline', heading.title, pos(LEFT, 330, 660, 340), 84, 'paper'),
    line('scope-rule', LEFT, 716, 660, 'paper'),
    text('subtitle', heading.subtitle, pos(LEFT, 742, 660, 76), 26, 'paper'),
    text('actions-heading', '{{what happens next}}', pos(920, 70, 600, 34), 22, 'ink-2', 500),
    ...[0, 1, 2].flatMap((i) => {
      const y = 190 + i * 164;
      return [
        line(`action-${i + 1}-rule`, 920, y, 600, i ? 'hair' : 'ink'),
        display(`action-${i + 1}-number`, `0${i + 1}`, pos(920, y + 26, 90, 54), 44, 'blue'),
        text(
          `action-${i + 1}-title`,
          `{{action ${i + 1}}}`,
          pos(1030, y + 24, 490, 46),
          32,
          'ink',
          500,
        ),
        text(
          `action-${i + 1}-detail`,
          '{{owner and result}}',
          pos(1030, y + 74, 490, 70),
          25,
          'ink-2',
        ),
      ];
    }),
    line('meta-rule', 920, 716, 600, 'ink'),
    ...['owner', 'date'].flatMap((id, i) => [
      text(`${id}-label`, `{{${id} label}}`, pos(920 + i * 310, 736, 290, 30), 20, 'ink-2'),
      text(`${id}-value`, `{{${id}}}`, pos(920 + i * 310, 768, 290, 64), 27, 'ink', 500),
    ]),
  ]);
}

export function quoteField(heading: EditorialHeading): Slide {
  return openSlide(heading, [
    field('quote-field', pos(0, 0, 420, 900), 'blue'),
    ...eyebrow(heading, LEFT, 'paper', 320),
    display('fact-value', '{{value}}', pos(LEFT, 200, 320, 120), 104, 'paper'),
    text('fact-label', '{{related fact}}', pos(LEFT, 334, 310, 130), 26, 'paper'),
    display('quote-mark', '\u201c', pos(LEFT - 12, 580, 320, 300), 380, 'paper'),
    {
      ...display('headline', '{{exact quotation}}', pos(500, 130, 1020, 440), 84),
      valign: 'bottom',
    },
    rule('speaker-rule', 500, 620, 72, 'accent'),
    text('speaker', '{{name or role}}', pos(500, 648, 1020, 44), 30, 'ink', 500),
    text(
      'speaker-context',
      '{{organization, place and date}}',
      pos(500, 696, 1020, 40),
      25,
      'ink-2',
    ),
  ]);
}

export function photoCover(heading: EditorialHeading): Slide {
  return openSlide(heading, [
    field('image-panel', pos(0, 0, 1600, 900), 'accent'),
    field('text-panel', pos(0, 0, 820, 900), 'blue'),
    ...eyebrow(heading, LEFT, 'paper'),
    {
      ...display('headline', heading.title, pos(LEFT, 250, 660, 400), 84, 'paper'),
      valign: 'bottom',
    },
    line('meta-rule', LEFT, 716, 660, 'paper'),
    text('subtitle', heading.subtitle, pos(LEFT, 742, 420, 76), 26, 'paper'),
    text('date', '{{date}}', pos(540, 742, 200, 38), 26, 'paper', 500),
  ]);
}

export function photoBand(heading: EditorialHeading): Slide {
  return openSlide(heading, [
    field('image-panel', pos(0, 0, 1600, 470), 'blue'),
    { ...display('headline', heading.title, pos(LEFT, 492, 1440, 130), 58), valign: 'bottom' },
    text('subtitle', heading.subtitle, pos(LEFT, 632, 1440, 40), 26, 'ink-2'),
    ...[0, 1, 2].flatMap((i) => {
      const x = LEFT + i * 490;
      return [
        line(`support-${i + 1}-rule`, x, 702, 460, 'ink'),
        display(`support-${i + 1}-label`, `{{support ${i + 1}}}`, pos(x, 718, 460, 44), 34, 'blue'),
        text(`support-${i + 1}-detail`, '{{one supporting fact}}', pos(x, 768, 440, 60), 24),
      ];
    }),
    text('evidence-source', heading.source, pos(LEFT, 848, 1320, 30), 17, 'ink-2'),
  ]);
}
