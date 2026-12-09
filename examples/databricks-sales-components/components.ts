// Source-backed slide compositions, not a second document or theme model.
// Evidence and source page references: docs/research/databricks-sales-components/catalog.md.
import type { Block, TextBlock } from '../../packages/schema/src/blocks.ts';
import type { BrandKit } from '../../packages/schema/src/brand.ts';
import type { Color } from '../../packages/schema/src/color.ts';
import type { DeckDocument, Slide } from '../../packages/schema/src/deck.ts';
import { SCHEMA_VERSION } from '../../packages/schema/src/deck.ts';
import type { Position } from '../../packages/schema/src/position.ts';
import { CONTENT_BOX } from '../../packages/schema/src/render.ts';
import catalog from './catalog.json' with { type: 'json' };

const [X, Y, W] = CONTENT_BOX;
const GAP = 32;
const THIRD = (W - GAP * 2) / 3;
const HALF = (W - GAP) / 2;

/** Native kit overrides. The compositions themselves contain no literal colors or font IDs. */
export const DATABRICKS_CORPORATE: BrandKit = {
  name: 'Databricks Corporate',
  appearance: 'light',
  colors: {
    light: {
      text: '#0b2026',
      background: '#f9f7f4',
      caption: '#5a6f77',
      hint: '#5a6f77',
      primary: '#ff3621',
      accent: '#2272b4',
    },
    dark: {
      text: '#f9f7f4',
      background: '#0b2026',
      caption: '#c4ccd6',
      hint: '#90a5b1',
      primary: '#ff5f46',
      accent: '#8acaff',
    },
  },
  fonts: { display: 'dm-sans', text: 'dm-sans' },
  mark: { kind: 'none' },
  footer: { logo: 'none' },
  counter: { show: false },
  frame: { rails: false, rules: false, crosses: false },
  lexicon: ['Databricks', 'Unity Catalog', 'Lakeflow', 'MLflow', 'Delta Lake', 'Genie'],
};

export const DATABRICKS_FIELD: BrandKit = {
  ...DATABRICKS_CORPORATE,
  name: 'Databricks Field',
  colors: {
    ...DATABRICKS_CORPORATE.colors,
    light: {
      ...DATABRICKS_CORPORATE.colors?.light,
      text: '#1b3139',
      background: '#f5f3f0',
    },
    dark: {
      ...DATABRICKS_CORPORATE.colors?.dark,
      background: '#1b3139',
    },
  },
};

function pos(x: number, y: number, w: number, h: number, group?: string): Position {
  return { x, y, w, h, ...(group ? { group } : {}) };
}

function text(
  id: string,
  value: string,
  box: Position,
  size = 26,
  color: Color = 'ink',
  weight: 400 | 500 = 400,
): TextBlock {
  return {
    id,
    type: 'text',
    text: value,
    color,
    padding: 0,
    typography: { size, weight, leading: 1.25 },
    pos: box,
  };
}

function plate(id: string, box: Position, fill: Color = 'plate'): Block {
  return { id, type: 'box', fill, stroke: 'hair', radius: 8, pos: box };
}

function rule(id: string, x: number, y: number, w: number, color: Color = 'hair'): Block {
  return {
    id,
    type: 'rule',
    orientation: 'horizontal',
    color,
    pos: pos(x, y, w, 2),
  };
}

function arrow(id: string, x: number, y: number, w: number, group: string): Block {
  return {
    id,
    type: 'shape',
    shape: 'arrow',
    stroke: 'ink',
    width: 1.5,
    arrowheads: 'end',
    pos: pos(x, y, w, 8, group),
  };
}

function header(kicker: string, title = '{{decision headline}}'): Block[] {
  return [
    text('kicker', kicker, pos(X, Y - 40, W, 28), 18, 'ink-2', 500),
    text('headline', title, pos(X, Y, W, 116), 44, 'ink', 500),
    rule('accent-rule', X, Y + 136, 72, 'blue'),
    rule('header-rule', X + 88, Y + 136, W - 88),
    text('evidence-source', '{{source / period / scope}}', pos(X, 789, W, 28), 18, 'ink-2'),
  ];
}

function slide(id: string, name: string, blocks: Block[], note = ''): Slide {
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    title: name,
    kind: 'content',
    layout: { type: 'freeform' },
    slots: { main: blocks },
    notes:
      'Reusable layout. Replace every {{slot}} with sourced content before presenting. ' +
      'Do not treat instructional data or source-kit claims as customer evidence. ' +
      note,
  };
}

function pillar(i: number, label: string, detail: string, y = 330): Block[] {
  const x = X + i * (THIRD + GAP);
  const group = `pillar-${i + 1}`;
  return [
    plate(`${group}-plate`, pos(x, y, THIRD, 350, group)),
    text(`${group}-number`, `0${i + 1}`, pos(x + 24, y + 24, 100, 42, group), 24, 'ink-2'),
    text(`${group}-label`, label, pos(x + 24, y + 92, THIRD - 48, 76, group), 34, 'ink', 500),
    text(`${group}-detail`, detail, pos(x + 24, y + 192, THIRD - 48, 126, group), 24),
  ];
}

/** A waterfall is not a native chart kind. Compose editable shapes, not a raster or HTML escape. */
export function costBridge(
  baseline: number,
  changes: readonly { label: string; value: number }[],
  unit: string,
): Slide {
  if (
    !Number.isFinite(baseline) ||
    baseline <= 0 ||
    changes.length < 1 ||
    changes.length > 4 ||
    changes.some((c) => !Number.isFinite(c.value))
  ) {
    throw new Error('Cost bridge needs a positive baseline and one to four finite changes.');
  }
  const totals = [baseline];
  for (const change of changes) totals.push((totals.at(-1) ?? 0) + change.value);
  if (totals.some((v) => !Number.isFinite(v) || v < 0)) {
    throw new Error('Cost bridge needs finite, nonnegative cumulative costs.');
  }
  const ceiling = Math.max(...totals);
  const bottom = 650;
  const chartHeight = 286;
  const count = changes.length + 2;
  const step = W / count;
  const bw = Math.min(148, step - 40);
  const blocks = header('Business case', '{{cost claim}}');
  blocks.push(text('unit', `Cost (${unit})`, pos(X, 286, W, 28), 20, 'ink-2'));
  blocks.push(rule('zero-baseline', X, bottom, W));
  const values = [baseline, ...changes.map((c) => c.value), totals.at(-1) ?? 0];
  const labels = ['Baseline', ...changes.map((c) => c.label), 'Proposed'];
  values.forEach((value, i) => {
    const total = i === 0 || i === values.length - 1;
    const upper = total ? value : Math.max(totals[i - 1] ?? 0, totals[i] ?? 0);
    const h = Math.max(2, (Math.abs(value) / ceiling) * chartHeight);
    const x = X + step * i + (step - bw) / 2;
    const y = bottom - (upper / ceiling) * chartHeight;
    const group = `bar-${i + 1}`;
    blocks.push({
      id: `${group}-shape`,
      type: 'box',
      fill: total ? 'ink' : value < 0 ? 'blue' : 'accent',
      strokeWidth: 0,
      pos: pos(x, y, bw, h, group),
    });
    blocks.push(
      text(
        `${group}-value`,
        `${value > 0 && !total ? '+' : ''}${value}`,
        pos(x, y - 38, bw, 30, group),
        24,
      ),
      text(`${group}-label`, labels[i] ?? '', pos(x - 20, bottom + 24, bw + 40, 64, group), 20),
    );
    if (i > 0 && i < values.length - 1) {
      blocks.push(
        rule(`bridge-${i}`, x + bw, bottom - ((totals[i] ?? 0) / ceiling) * chartHeight, step - bw),
      );
    }
  });
  return slide(
    'cost-bridge',
    'Cost bridge',
    blocks,
    'Values are instructional index units, not customer savings. Regenerate with approved inputs. ' +
      'The proposed total includes positive transition costs and negative savings; do not hide offsets.',
  );
}

export function componentSlides(): Slide[] {
  const scorecard = slide('proof-scorecard', 'Proof scorecard', [
    ...header('Proof of value'),
    ...Array.from({ length: 3 }, (_, i) => {
      const x = X + i * (THIRD + GAP);
      const group = `metric-${i + 1}`;
      return [
        plate(`${group}-plate`, pos(x, 320, THIRD, 300, group)),
        text(`${group}-label`, '{{metric + unit}}', pos(x + 24, 348, THIRD - 48, 64, group), 24),
        text(
          `${group}-value`,
          '{{value}}',
          pos(x + 24, 432, THIRD - 48, 80, group),
          58,
          'ink',
          500,
        ),
        text(
          `${group}-baseline`,
          '{{baseline / target}}',
          pos(x + 24, 542, THIRD - 48, 56, group),
          20,
          'ink-2',
        ),
      ];
    }).flat(),
    text('test-conditions', '{{test conditions and acceptance decision}}', pos(X, 676, W, 72), 26),
  ]);

  const comparison = slide('before-after', 'Before and after', [
    ...header('Change case'),
    text('before-label', '{{current state}}', pos(X, 320, HALF, 48), 34, 'ink', 500),
    text('after-label', '{{proposed state}}', pos(X + HALF + GAP, 320, HALF, 48), 34, 'ink', 500),
    ...Array.from({ length: 3 }, (_, i) => [
      rule(`row-${i + 1}`, X, 398 + i * 108, W),
      text(`before-${i + 1}`, `{{constraint ${i + 1}}}`, pos(X, 420 + i * 108, HALF - 24, 72), 26),
      text(
        `after-${i + 1}`,
        `{{matched change ${i + 1}}}`,
        pos(X + HALF + GAP, 420 + i * 108, HALF, 72),
        26,
      ),
    ]).flat(),
  ]);

  const architecture = slide(
    'reference-architecture',
    'Governed reference architecture',
    [
      ...header('Architecture'),
      ...['Sources', 'Ingest', 'Refine', 'Serve'].flatMap((label, i) => {
        const w = (W - 3 * 48) / 4;
        const x = X + i * (w + 48);
        const group = `lane-${i + 1}`;
        return [
          plate(`${group}-plate`, pos(x, 320, w, 304, group)),
          text(`${group}-label`, label, pos(x + 20, 344, w - 40, 48, group), 26, 'ink', 500),
          text(
            `${group}-nodes`,
            `{{${label.toLowerCase()} nodes}}`,
            pos(x + 20, 436, w - 40, 148, group),
            24,
          ),
          ...(i < 3 ? [arrow(`${group}-flow`, x + w + 8, 465, 32, 'data-flow')] : []),
        ];
      }),
      plate('governance-band', pos(X, 660, W, 72, 'governance'), 'ink'),
      text(
        'governance-label',
        '{{shared governance, identity and observability}}',
        pos(X + 24, 678, W - 48, 40, 'governance'),
        26,
        'paper',
      ),
    ],
    'Keep cloud and product icons optional; add genuine approved assets, never redraw them.',
  );

  const plan = slide(
    'phased-plan',
    'Phased rollout plan',
    [
      ...header('Delivery plan'),
      ...['Discover', 'Prove', 'Harden', 'Expand'].flatMap((label, i) => {
        const x = X + 320 + i * 248;
        return [text(`phase-${i + 1}`, label, pos(x, 316, 232, 36), 24, 'ink', 500)];
      }),
      ...Array.from({ length: 4 }, (_, i) => {
        const y = 394 + i * 80;
        const group = `workstream-${i + 1}`;
        return [
          text(`${group}-label`, `{{workstream ${i + 1}}}`, pos(X, y, 300, 54, group), 24),
          plate(`${group}-track`, pos(X + 320, y, W - 320, 56, group)),
          {
            id: `${group}-bar`,
            type: 'box',
            fill: i % 2 ? 'blue' : 'ink',
            strokeWidth: 0,
            radius: 8,
            pos: pos(X + 320 + i * 180, y + 8, 340, 40, group),
          } satisfies Block,
        ];
      }).flat(),
      text('exit-gates', '{{phase exit gates / owner / dates}}', pos(X, 732, W, 40), 24),
    ],
    'Bar lengths are placeholders, not durations. Set positions from dated workstream intervals.',
  );

  const table = slide(
    'evidence-table',
    'Evaluation evidence table',
    [
      ...header('Evaluation evidence'),
      {
        id: 'results',
        type: 'table',
        size: 20,
        columns: [{ width: 340 }, { width: 310 }, { width: 310 }, { width: 366 }],
        rows: [
          {
            header: true,
            height: 64,
            cells: ['Measure', 'Baseline', 'Observed', 'Method / scope'],
          },
          ...Array.from({ length: 4 }, (_, i) => ({
            height: 78,
            cells: [`{{measure ${i + 1}}}`, '{{baseline}}', '{{observed}}', '{{evidence}}'],
          })),
        ],
        border: { weight: 1, color: 'hair' },
        pos: pos(X, 330, W, 400),
      },
    ],
    'Use equal workloads and denominators. Table header uses ink, not white text on bright coral.',
  );

  const summary = slide('executive-summary', 'Decision summary', [
    ...header('Executive summary'),
    ...Array.from({ length: 3 }, (_, i) => {
      const y = 320 + i * 116;
      return [
        text(`number-${i + 1}`, `0${i + 1}`, pos(X, y, 72, 48), 26, 'ink-2'),
        text(
          `finding-${i + 1}`,
          `{{finding ${i + 1}}}`,
          pos(X + 100, y, W - 100, 42),
          26,
          'ink',
          500,
        ),
        text(
          `support-${i + 1}`,
          '{{supporting evidence and implication}}',
          pos(X + 100, y + 46, W - 100, 52),
          24,
          'ink-2',
        ),
        rule(`finding-rule-${i + 1}`, X, y + 108, W),
      ];
    }).flat(),
    text(
      'decision-request',
      '{{decision requested / owner / date}}',
      pos(X, 714, W, 54),
      26,
      'ink',
      500,
    ),
  ]);

  const chart = slide(
    'benchmark-chart',
    'Benchmark and implication',
    [
      ...header('Measured comparison'),
      {
        id: 'benchmark',
        type: 'chart',
        kind: 'column',
        categories: ['Workload A', 'Workload B', 'Workload C'],
        series: [
          { name: 'Baseline', values: [100, 100, 100], color: 'ink-2' },
          { name: 'Proposed', values: [70, 60, 55], color: 'blue' },
        ],
        legend: 'bottom',
        labels: true,
        numberFormat: 'plain',
        pos: pos(X, 330, 820, 400),
      },
      plate('implication-plate', pos(X + 876, 330, W - 876, 370)),
      text(
        'implication-label',
        'Business implication',
        pos(X + 900, 358, W - 924, 68),
        24,
        'ink',
        500,
      ),
      text(
        'implication',
        '{{interpretation with unit and denominator}}',
        pos(X + 900, 448, W - 924, 208),
        26,
      ),
    ],
    'Numeric series are instructional indexed values, not a benchmark claim. Replace the data, ' +
      'categories and units together. Zero baseline remains visible.',
  );

  const matrix = slide(
    'use-case-matrix',
    'Use case prioritization',
    [
      ...header('Prioritization'),
      text('vertical-axis', 'Business value increases upward', pos(X, 300, W, 36), 20, 'ink-2'),
      ...['Invest selectively', 'Do first', 'Defer', 'Quick wins']
        .flatMap((label, i) => {
          const x = X + (i % 2) * (HALF + GAP);
          const y = 352 + Math.floor(i / 2) * 184;
          const group = `quadrant-${i + 1}`;
          return [
            plate(`${group}-plate`, pos(x, y, HALF, 160, group)),
            text(
              `${group}-label`,
              label,
              pos(x + 24, y + 16, HALF - 48, 44, group),
              26,
              'ink',
              500,
            ),
            text(
              `${group}-items`,
              '{{use cases / evidence}}',
              pos(x + 24, y + 76, HALF - 48, 64, group),
              24,
            ),
          ];
        })
        .flat(),
      text(
        'horizontal-axis',
        'Delivery feasibility increases to the right',
        pos(X, 738, W, 34),
        20,
        'ink-2',
      ),
    ],
    'Axes are explicit: high value and high feasibility is top-right. Score named criteria, not intuition.',
  );

  const medallion = slide(
    'medallion-process',
    'Data quality progression',
    [
      ...header('Data design'),
      ...['Bronze', 'Silver', 'Gold'].flatMap((label, i) => {
        const x = X + i * (THIRD + GAP);
        const group = `stage-${i + 1}`;
        return [
          plate(`${group}-plate`, pos(x, 330, THIRD, 338, group)),
          text(`${group}-label`, label, pos(x + 24, 358, THIRD - 48, 58, group), 34, 'ink', 500),
          text(
            `${group}-contract`,
            '{{data contract}}',
            pos(x + 24, 444, THIRD - 48, 68, group),
            26,
          ),
          text(
            `${group}-quality`,
            '{{quality / consumer}}',
            pos(x + 24, 558, THIRD - 48, 74, group),
            24,
            'ink-2',
          ),
          ...(i < 2
            ? [arrow(`${group}-flow`, x + THIRD + 4, 490, GAP - 8, 'refinement-flow')]
            : []),
        ];
      }),
      text('replay-rule', '{{replay, lineage and access rules}}', pos(X, 704, W, 56), 26),
    ],
    'Stage names carry meaning, not metal-colored fills. This remains readable without color.',
  );

  const milestones = slide('milestone-journey', 'Milestone journey', [
    ...header('Adoption milestones'),
    rule('journey-line', X + 16, 390, W - 32),
    ...Array.from({ length: 4 }, (_, i) => {
      const w = (W - GAP * 3) / 4;
      const x = X + i * (w + GAP);
      const group = `milestone-${i + 1}`;
      return [
        {
          id: `${group}-dot`,
          type: 'shape',
          shape: 'ellipse',
          fill: 'blue',
          stroke: 'blue',
          pos: pos(x, 377, 28, 28, group),
        } satisfies Block,
        text(`${group}-date`, '{{date}}', pos(x, 432, w, 36, group), 20, 'ink-2'),
        text(`${group}-title`, `{{milestone ${i + 1}}}`, pos(x, 492, w, 82, group), 26, 'ink', 500),
        text(`${group}-exit`, '{{exit criterion}}', pos(x, 604, w, 112, group), 24),
      ];
    }).flat(),
  ]);

  const evidence = slide(
    'evidence-panel',
    'Evidence with interpretation',
    [
      ...header('Customer evidence'),
      text('finding', '{{finding}}', pos(X, 330, 420, 90), 34, 'ink', 500),
      text(
        'interpretation',
        '{{what the evidence establishes and where it does not generalize}}',
        pos(X, 446, 420, 260),
        26,
      ),
      plate('evidence-holder', pos(X + 476, 330, W - 476, 382)),
      text(
        'evidence-slot',
        '{{native chart / table / approved screenshot}}',
        pos(X + 508, 446, W - 540, 140),
        34,
      ),
      text(
        'evidence-caption',
        '{{measurement, source and relevant conditions}}',
        pos(X + 476, 730, W - 476, 46),
        20,
        'ink-2',
      ),
    ],
    'Replace the holder text with actual native evidence or one scoped screenshot. Never rasterize the slide.',
  );

  const pillars = slide('value-pillars', 'Three value drivers', [
    ...header('Value drivers'),
    ...[0, 1, 2].flatMap((i) =>
      pillar(i, `{{driver ${i + 1}}}`, '{{mechanism and measurable outcome}}'),
    ),
    text(
      'value-chain',
      '{{how the drivers combine without double-counting value}}',
      pos(X, 716, W, 56),
      24,
      'ink-2',
    ),
  ]);

  const capability = slide(
    'capability-comparison',
    'Evidence-based capability comparison',
    [
      ...header('Decision criteria'),
      {
        id: 'capabilities',
        type: 'table',
        size: 20,
        columns: [{ width: 380 }, { width: 310 }, { width: 310 }, { width: 326 }],
        rows: [
          {
            header: true,
            height: 64,
            cells: ['Criterion', '{{option A}}', '{{option B}}', 'Evidence'],
          },
          ...Array.from({ length: 4 }, (_, i) => ({
            height: 80,
            cells: [`{{criterion ${i + 1}}}`, '{{support}}', '{{support}}', '{{source / date}}'],
          })),
        ],
        border: { weight: 1, color: 'hair' },
        pos: pos(X, 330, W, 410),
      },
    ],
    'Use explicit supported/partial/unverified language and criterion-level sources. Do not inherit ' +
      'the source kit’s unverified competitive scores or treat ordinal ratings as percentages.',
  );

  const close = slide('decision-close', 'Decision and next action', [
    ...header('Next step', '{{decision to make}}'),
    text(
      'requested-action',
      '{{specific action and expected output}}',
      pos(X, 340, 840, 136),
      44,
      'ink',
      500,
    ),
    text('owner', 'Owner: {{name}}', pos(X, 548, 840, 56), 26),
    text('when', 'By: {{date}}', pos(X, 622, 840, 56), 26),
    plate('success-plate', pos(X + 904, 330, W - 904, 350)),
    text('success', '{{acceptance criterion}}', pos(X + 928, 390, W - 952, 234), 26),
  ]);

  const quote = slide(
    'attributed-quote',
    'Attributed customer proof',
    [
      ...header('Customer voice', '{{quote takeaway}}'),
      plate('quote-plate', pos(X, 330, W, 330)),
      text('quotation', '“{{approved customer quote}}”', pos(X + 40, 378, W - 80, 190), 44),
      text(
        'attribution',
        '{{person / role / organization}}',
        pos(X + 40, 590, W - 80, 44),
        24,
        'ink-2',
      ),
      text(
        'permission',
        '{{public case-study reference or internal permission}}',
        pos(X, 710, W, 60),
        24,
      ),
    ],
    'The source template quote establishes composition only, not customer permission or an endorsement.',
  );

  const outcomes = slide('outcome-triptych', 'Three measured outcomes', [
    ...header('Business outcomes'),
    ...Array.from({ length: 3 }, (_, i) => {
      const x = X + i * (THIRD + GAP);
      const group = `outcome-${i + 1}`;
      return [
        rule(`${group}-rule`, x, 380, THIRD),
        text(`${group}-value`, '{{value}}', pos(x, 428, THIRD, 90, group), 58, 'ink', 500),
        text(`${group}-label`, '{{outcome + unit}}', pos(x, 548, THIRD, 96, group), 26),
        text(
          `${group}-scope`,
          '{{period / denominator}}',
          pos(x, 676, THIRD, 64, group),
          20,
          'ink-2',
        ),
      ];
    }).flat(),
  ]);

  const statement = slide('power-statement', 'Power statement', [
    text(
      'statement',
      '{{one supported strategic claim}}',
      pos(X, 300, W - 96, 260),
      58,
      'ink',
      500,
    ),
    rule('statement-accent', X, 612, 96, 'blue'),
    text('support', '{{one line of evidence or implication}}', pos(X, 660, W, 86), 26, 'ink-2'),
  ]);

  const cover = slide(
    'cover',
    'Restrained presentation cover',
    [
      text('organization', '{{organization / meeting}}', pos(X, 146, W, 52), 26, 'ink-2'),
      text('deck-title', '{{short presentation title}}', pos(X, 334, W - 160, 206), 72, 'ink', 500),
      rule('cover-accent', X, 596, 96, 'blue'),
      text('presenter', '{{presenter / role / date}}', pos(X, 654, W, 68), 26),
    ],
    'Add a genuine logo through the native brand asset slots. Do not synthesize a Databricks mark.',
  );

  const divider = slide('section-divider', 'Section divider', [
    text('section-number', '{{section number}}', pos(X, 280, W, 42), 24, 'ink-2'),
    text('section-title', '{{section title}}', pos(X, 378, W - 160, 178), 72, 'ink', 500),
    rule('section-accent', X, 612, 96, 'blue'),
    text('section-purpose', '{{question this section answers}}', pos(X, 666, W, 88), 26),
  ]);

  const agenda = slide('agenda', 'Question-led agenda', [
    ...header('Agenda', '{{meeting objective}}'),
    ...Array.from({ length: 4 }, (_, i) => [
      text(`agenda-number-${i + 1}`, `0${i + 1}`, pos(X, 328 + i * 102, 80, 50), 26, 'ink-2'),
      text(
        `agenda-item-${i + 1}`,
        `{{decision question ${i + 1}}}`,
        pos(X + 112, 328 + i * 102, W - 112, 70),
        34,
      ),
      rule(`agenda-rule-${i + 1}`, X, 410 + i * 102, W),
    ]).flat(),
  ]);

  const grid = slide(
    'four-part-framework',
    'Four-part framework',
    [
      ...header('Framework'),
      ...Array.from({ length: 4 }, (_, i) => {
        const x = X + (i % 2) * (HALF + GAP);
        const y = 326 + Math.floor(i / 2) * 208;
        const group = `part-${i + 1}`;
        return [
          plate(`${group}-plate`, pos(x, y, HALF, 180, group)),
          text(
            `${group}-label`,
            `{{dimension ${i + 1}}}`,
            pos(x + 24, y + 22, HALF - 48, 54, group),
            26,
            'ink',
            500,
          ),
          text(
            `${group}-detail`,
            '{{evidence / implication}}',
            pos(x + 24, y + 96, HALF - 48, 66, group),
            24,
          ),
        ];
      }).flat(),
    ],
    'Four categories, not a 2×2 chart: do not imply axes, order or quantitative distance.',
  );

  const success = slide(
    'success-contract',
    'Joint success contract',
    [
      ...header('Acceptance criteria'),
      {
        id: 'criteria',
        type: 'table',
        size: 20,
        columns: [{ width: 330 }, { width: 260 }, { width: 260 }, { width: 476 }],
        rows: [
          {
            header: true,
            height: 64,
            cells: ['Business output', 'Baseline', 'Acceptance target', 'Method / owner'],
          },
          ...Array.from({ length: 4 }, (_, i) => ({
            height: 80,
            cells: [`{{output ${i + 1}}}`, '{{baseline}}', '{{target}}', '{{test / owner}}'],
          })),
        ],
        border: { weight: 1, color: 'hair' },
        pos: pos(X, 330, W, 410),
      },
    ],
    'Targets are proposed until the customer agrees. Distinguish unknown baselines from zero.',
  );

  const workflow = slide(
    'quality-gate-flow',
    'Quality-gated workflow',
    [
      ...header('Operational design'),
      ...['Ingest', 'Transform', 'Validate', 'Publish'].flatMap((label, i) => {
        const w = (W - 3 * 48) / 4;
        const x = X + i * (w + 48);
        const group = `step-${i + 1}`;
        return [
          plate(`${group}-plate`, pos(x, 354, w, 228, group)),
          text(`${group}-label`, label, pos(x + 20, 382, w - 40, 48, group), 26, 'ink', 500),
          text(`${group}-contract`, '{{input / output}}', pos(x + 20, 470, w - 40, 88, group), 24),
          ...(i < 3 ? [arrow(`${group}-flow`, x + w + 8, 462, 32, 'workflow-flow')] : []),
        ];
      }),
      plate('failure-band', pos(X, 640, W, 104)),
      text(
        'failure-rule',
        '{{failed check → hold publish → notify owner → recovery rule}}',
        pos(X + 24, 666, W - 48, 64),
        26,
      ),
    ],
    'The failure rule is part of the workflow. Do not imply a failed validation still publishes.',
  );

  const lineage = slide(
    'lineage-chain',
    'Trace a business number to its source',
    [
      ...header('Governance'),
      text(
        'business-meaning',
        '{{business definition and accountable owner}}',
        pos(X, 350, 450, 210),
        34,
      ),
      ...['Business output', 'Curated definition', 'Source records'].flatMap((label, i) => {
        const y = 326 + i * 148;
        const x = X + 520;
        return [
          plate(`lineage-${i + 1}-plate`, pos(x, y, W - 520, 112)),
          text(`lineage-${i + 1}-label`, label, pos(x + 24, y + 14, W - 568, 32), 20, 'ink-2'),
          text(
            `lineage-${i + 1}-object`,
            '{{object / owner / version}}',
            pos(x + 24, y + 58, W - 568, 42),
            26,
          ),
          ...(i < 2
            ? [
                {
                  id: `lineage-${i + 1}-flow`,
                  type: 'shape',
                  shape: 'arrow',
                  orientation: 'vertical',
                  arrowheads: 'end',
                  stroke: 'ink',
                  pos: pos(x + (W - 520) / 2, y + 118, 8, 24, 'lineage-flow'),
                } satisfies Block,
              ]
            : []),
        ];
      }),
    ],
    'Arrows read traces to, not data flows to. Keep definition, grain and owner explicit.',
  );

  const ownership = slide(
    'ownership-matrix',
    'Access and ownership matrix',
    [
      ...header('Operating model'),
      {
        id: 'ownership',
        type: 'table',
        size: 20,
        columns: [{ width: 280 }, { width: 330 }, { width: 330 }, { width: 386 }],
        rows: [
          {
            header: true,
            height: 64,
            cells: ['Group', 'Data access', 'Output ownership', 'Operating duty'],
          },
          ...Array.from({ length: 4 }, (_, i) => ({
            height: 80,
            cells: [
              `{{group ${i + 1}}}`,
              '{{least privilege}}',
              '{{owned output}}',
              '{{review / operate}}',
            ],
          })),
        ],
        border: { weight: 1, color: 'hair' },
        pos: pos(X, 330, W, 410),
      },
    ],
    'An ownership diagram is not evidence that permissions have been granted.',
  );

  const capacity = slide(
    'capacity-allocation',
    'Delivery capacity allocation',
    [
      ...header('Delivery capacity'),
      text('capacity-total', '{{total}}', pos(X, 354, 480, 120), 88, 'ink', 500),
      text('capacity-unit', '{{team-days / period}}', pos(X, 508, 480, 80), 26, 'ink-2'),
      {
        id: 'capacity-table',
        type: 'table',
        size: 20,
        columns: [{ width: 430 }, { width: 220, align: 'right' }],
        rows: [
          { header: true, height: 56, cells: ['Workstream', 'Allocation'] },
          ...Array.from({ length: 4 }, (_, i) => ({
            height: 66,
            cells: [`{{workstream ${i + 1}}}`, '{{units}}'],
          })),
        ],
        pos: pos(X + 640, 330, W - 640, 344),
      },
      text(
        'capacity-check',
        '{{sum of allocations = total; dependencies and exclusions}}',
        pos(X, 706, W, 58),
        26,
      ),
    ],
    'Keep arithmetic, units and period consistent. Capacity is an input to value, not proof of ROI.',
  );

  const model = slide(
    'semantic-model',
    'Shared semantic model',
    [
      ...header('Shared definitions'),
      ...['Dimension', 'Fact', 'Output'].flatMap((label, i) => {
        const x = X + i * (THIRD + GAP);
        const group = `entity-${i + 1}`;
        return [
          plate(`${group}-plate`, pos(x, 330, THIRD, 370, group)),
          text(`${group}-label`, label, pos(x + 24, 354, THIRD - 48, 44, group), 26, 'ink', 500),
          text(`${group}-name`, '{{object name}}', pos(x + 24, 424, THIRD - 48, 50, group), 26),
          rule(`${group}-rule`, x + 24, 494, THIRD - 48),
          text(
            `${group}-keys`,
            '{{keys / fields / grain}}',
            pos(x + 24, 522, THIRD - 48, 140, group),
            24,
            'ink-2',
          ),
          ...(i < 2 ? [arrow(`${group}-link`, x + THIRD + 4, 476, GAP - 8, 'model-links')] : []),
        ];
      }),
      text(
        'model-grain',
        '{{join cardinality / business grain / definition owner}}',
        pos(X, 730, W, 40),
        24,
      ),
    ],
    'Not the medallion pattern. Label cardinality and grain; the drawing alone does not validate joins.',
  );

  const query = slide(
    'query-evidence',
    'Query and result evidence',
    [
      ...header('Technical evidence'),
      plate('query-plate', pos(X, 330, 804, 394)),
      text('query-label', '{{query / version}}', pos(X + 24, 350, 756, 40), 20, 'ink-2'),
      text(
        'query-text',
        '{{reviewed query with bounded line length}}',
        pos(X + 24, 422, 756, 260),
        26,
      ),
      {
        id: 'query-result',
        type: 'table',
        size: 20,
        columns: [{ width: 236 }, { width: 238, align: 'right' }],
        rows: [
          { header: true, height: 60, cells: ['{{dimension}}', '{{measure}}'] },
          ...Array.from({ length: 3 }, () => ({ height: 72, cells: ['{{key}}', '{{value}}'] })),
        ],
        pos: pos(X + 852, 330, W - 852, 300),
      },
      text(
        'query-scope',
        '{{unit / filter / grain / execution time}}',
        pos(X + 852, 660, W - 852, 112),
        24,
        'ink-2',
      ),
    ],
    'Use a supported catalog mono face only if available in the chosen brand. Keep SQL editable.',
  );

  const gate = slide(
    'readiness-gate',
    'Readiness decision gate',
    [
      ...header('Pilot decision', '{{expand, revise or stop}}'),
      text('gate-date', '{{gate}}', pos(X, 354, 480, 120), 72, 'ink', 500),
      text('gate-timing', '{{review date / cohort}}', pos(X, 512, 480, 90), 26, 'ink-2'),
      ...['Business acceptance', 'Measured performance', 'Operating readiness'].flatMap(
        (label, i) => [
          text(
            `gate-${i + 1}-label`,
            label,
            pos(X + 576, 330 + i * 126, W - 576, 40),
            26,
            'ink',
            500,
          ),
          text(
            `gate-${i + 1}-evidence`,
            '{{evidence / owner / status}}',
            pos(X + 576, 378 + i * 126, W - 576, 60),
            24,
          ),
          rule(`gate-${i + 1}-rule`, X + 576, 448 + i * 126, W - 576),
        ],
      ),
      text(
        'gate-branches',
        '{{expand criterion}}  /  {{revise criterion}}  /  {{stop criterion}}',
        pos(X, 726, W, 48),
        24,
      ),
    ],
    'Define a stop branch as well as a success branch. Unknown or untested is not passed.',
  );

  const slides: Slide[] = [
    scorecard,
    costBridge(
      100,
      [
        { label: 'Compute', value: -20 },
        { label: 'Licenses', value: -15 },
        { label: 'Operations', value: -10 },
      ],
      'index',
    ),
    comparison,
    architecture,
    plan,
    table,
    summary,
    chart,
    matrix,
    medallion,
    milestones,
    evidence,
    pillars,
    capability,
    close,
    quote,
    outcomes,
    statement,
    grid,
    cover,
    divider,
    agenda,
    success,
    workflow,
    lineage,
    ownership,
    capacity,
    model,
    query,
    gate,
  ];
  const ranks = new Map(catalog.components.map((c) => [c.id, c.rank]));
  return slides.sort((a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity));
}

export function componentDocument(
  brand: BrandKit | undefined = DATABRICKS_CORPORATE,
): DeckDocument {
  const slides = componentSlides();
  return {
    deck: {
      schemaVersion: SCHEMA_VERSION,
      id: 'databricks-sales-components',
      title: 'Databricks sales component library',
      theme: 'simple',
      defaults: { appearance: 'light', counter: 'off' },
      ...(brand ? { brand } : {}),
      sections: [
        { id: 'components', name: 'Ranked components', slideIds: slides.map((s) => s.id) },
      ],
      assets: {},
      revision: 0,
      createdAt: '2026-12-09T00:00:00.000Z',
      updatedAt: '2026-12-09T00:00:00.000Z',
    },
    slides: Object.fromEntries(slides.map((s) => [s.id, s])),
  };
}
