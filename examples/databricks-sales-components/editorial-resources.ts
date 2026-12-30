import { deliveryTimeline, evidenceLanes, rankedValue, routeComparison } from './editorial.ts';
import type { EditorialHeading } from './editorial.ts';
import {
  bandColumns,
  chartInsight,
  colorRoadmap,
  colorStatement,
  focusTable,
  heroFigure,
  imageStory,
  metricMosaic,
  openingCover,
  photoBand,
  photoCover,
  priorityMap,
  quoteField,
  shareBreakdown,
  splitClose,
  valueWaterfall,
} from './editorial-layouts.ts';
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
      description: 'Rank up to six options by one measure with long horizontal bars',
      dataEdits:
        'Recompute every bar: w = value / largest value * 690. Give accent only to the rows the headline names and ink-2 to the rest. Use one to six rows spaced min(94, 440 / rows) apart.',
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
      description: 'Compare two or three options by total size and the part that is ready',
      dataEdits:
        'Recompute both widths: w = value / largest total * 410. Ready must not exceed total. Remove the ready bar when it is zero.',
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
      description: 'Show what is known and what is still missing for each input',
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
      description: 'Show overlapping workstreams and gates on one calendar',
      dataEdits:
        'With step = 1050 / periods, each bar and gate starts at x = 450 + (start - 1) * step and spans (end - start + 1) * step. Space rows min(110, 396 / rows) apart and center each 46 px bar in its row. Rename the period headings for months or quarters.',
      slide: deliveryTimeline(heading('editorial-delivery-timeline'), 12, [
        { label: '{{align}}', start: 1, end: 2, gate: '{{scope gate}}' },
        { label: '{{build}}', start: 2, end: 6, gate: '{{first output}}' },
        { label: '{{test}}', start: 7, end: 9, gate: '{{test results}}' },
        { label: '{{decide}}', start: 10, end: 12, gate: '{{decision}}' },
      ]),
    },
    {
      family: 'cover',
      name: 'Photo cover',
      description: 'Open the deck on a full-bleed photograph with the title on a color field',
      dataEdits:
        'Replace image-panel with { id, type: "picture", asset: <asset id>, alt, mask: "rect", position: "center", pos } at the same pos, kept first in the blocks so it stays behind the text. Use a landscape photograph at least 900 px wide of the subject, never a screenshot, and set position so faces and lettering stay in view. With no such photograph use another layout. Its left 820 px are covered by text-panel.',
      slide: photoCover(heading('editorial-photo-cover')),
    },
    {
      family: 'section-divider',
      name: 'Photo band',
      description:
        'Open a part of the deck with a wide photograph above its claim and three supports',
      dataEdits:
        'Replace image-panel with { id, type: "picture", asset: <asset id>, alt, mask: "rect", position: "center", pos } at the same pos, kept first in the blocks so it stays behind the text. Use a landscape photograph at least 900 px wide of the subject, never a screenshot, and set position so faces and lettering stay in view. With no such photograph use another layout.',
      slide: photoBand(heading('editorial-photo-band')),
    },
    {
      family: 'cover',
      name: 'Split cover',
      description: 'Open the deck with a color field, a large title and a full-height picture',
      dataEdits:
        'image-panel is a color field for a real picture. Replace it with { id, type: "picture", asset: <asset id>, alt, mask: "rect", position: "center", pos } at the same pos, choosing position so nothing important is cut. Use only a picture of the subject itself, never an unrelated stock scene. A phone or app store capture is tall: set the picture to x 1184, w 416, h 900, remove image-panel and widen the headline and meta-rule to 1000. Never leave a strip of field beside a picture. With no suitable picture keep the field.',
      slide: openingCover(heading('editorial-opening-cover')),
    },
    {
      family: 'power-statement',
      name: 'Color statement',
      description: 'Make the main claim on a full color field with three short supports',
      dataEdits: 'No data edits. Keep the claim under ten words.',
      slide: colorStatement(heading('editorial-color-statement')),
    },
    {
      family: 'outcome-triptych',
      name: 'Hero figure',
      description: 'Lead with one very large number, its meaning and three supporting rows',
      dataEdits:
        'hero-value is 250 px: use up to four characters, or reduce its size to fit 720 px.',
      slide: heroFigure(heading('editorial-hero-figure')),
    },
    {
      family: 'use-case-matrix',
      name: 'Priority map',
      description: 'Place options on two measures and say where to start',
      dataEdits:
        'Place each point at x = 80 + feasibility * 860 and y = 770 - value * 430, both from 0 to 1, with its label 26 px to the right. Move map-focus to the quadrant you recommend.',
      slide: priorityMap(heading('editorial-priority-map')),
    },
    {
      family: 'benchmark-chart',
      name: 'Chart and insight',
      description: 'Show a trend or comparison in a native chart beside the figure that matters',
      dataEdits:
        'Replace every category and value with chart.setData. The two figures must agree with the chart. Use kind line for a long series.',
      slide: chartInsight(heading('editorial-chart-insight')),
    },
    {
      family: 'proof-scorecard',
      name: 'Metric mosaic',
      description: 'Show four measures with their baselines and emphasize one',
      dataEdits:
        'metric-2 is the emphasized cell. Put the most important measure there or swap the fills and text colors of two cells.',
      slide: metricMosaic(heading('editorial-metric-mosaic')),
    },
    {
      family: 'cost-bridge',
      name: 'Value waterfall',
      description: 'Explain how separate changes move a starting value to a result',
      dataEdits:
        'With scale = 350 / largest running total, a bar spans y = 730 - high * scale to 730 - low * scale. First and last bars start at zero. Each change starts at the previous running total. Column step is 1440 / bars, bar width step - 24.',
      slide: valueWaterfall(
        heading('editorial-value-waterfall'),
        { label: '{{starting value}}', value: 6, display: '{{value}}' },
        [2, 1.5, 1].map((value, i) => ({
          label: `{{change ${i + 1}}}`,
          value: -value,
          display: '{{change}}',
        })),
        { label: '{{result}}', display: '{{value}}' },
      ),
    },
    {
      family: 'milestone-journey',
      name: 'Color roadmap',
      description: 'Show three phases with dates and exit gates on a full color field',
      dataEdits: 'Dates are 72 px: use short forms such as Q1 or Day 30.',
      slide: colorRoadmap(heading('editorial-color-roadmap')),
    },
    {
      family: 'before-after',
      name: 'Focus comparison',
      description: 'Compare current and proposed states row by row with the proposal highlighted',
      dataEdits: 'Remove unused rows together with their rules and shorten focus-column to match.',
      slide: focusTable(heading('editorial-focus-comparison')),
    },
    {
      family: 'evidence-panel',
      name: 'Picture story',
      description: 'Explain a product, place or experience beside a full-height picture',
      dataEdits:
        'image-panel is a color field for a real picture. Replace it with { id, type: "picture", asset: <asset id>, alt, mask: "rect", position: "center", pos } at the same pos, choosing position so nothing important is cut. Use only a picture of the subject itself, never an unrelated stock scene. A phone or app store capture is tall: set the picture to x 0, w 416, h 900, remove image-panel, move every text and rule 260 px left and widen them by 260. Never leave a strip of field beside a picture. With no suitable picture keep the field.',
      slide: imageStory(heading('editorial-picture-story')),
    },
    {
      family: 'attributed-quote',
      name: 'Quote field',
      description: 'Give one real quotation a page of its own in large type',
      dataEdits:
        'Copy the quotation exactly and keep it under 25 words. Name who said it and when. The fact beside it must relate to the quotation; remove both fact blocks when there is none.',
      slide: quoteField(heading('editorial-quote-field')),
    },
    {
      family: 'ownership-matrix',
      name: 'Band columns',
      description: 'Show three to five owners, risks or workstreams under a color band',
      dataEdits:
        'For n columns set each width to (1440 - 32 * (n - 1)) / n and start column i at x = 80 + i * (width + 32).',
      slide: bandColumns(heading('editorial-band-columns'), 3),
    },
    {
      family: 'capacity-allocation',
      name: 'Share breakdown',
      description: 'Divide a budget, capacity or total into two to four parts',
      dataEdits:
        'Parts must sum to the total. Bar widths are value / total * 1440, placed end to end from x = 80.',
      slide: shareBreakdown(
        heading('editorial-share-breakdown'),
        '{{total}}',
        '{{unit and period}}',
        [40, 30, 20, 10].map((value, i) => ({
          label: `{{part ${i + 1}}}`,
          value,
          display: '{{share}}',
        })),
      ),
    },
    {
      family: 'decision-close',
      name: 'Split close',
      description: 'End with the decision on a color field and three next actions',
      dataEdits: 'No data edits. Rename the owner and date labels when others fit better.',
      slide: splitClose(heading('editorial-split-close')),
    },
  ];
}

export function editorialIndex() {
  return editorialResources().map(({ family, name, description, slide }) => ({
    id: slide.id,
    family,
    name,
    description,
    card: `references/editorial/${slide.id}.json`,
    slide: `assets/slides/${slide.id}.json`,
  }));
}

export function editorialCards() {
  return editorialResources().map(({ family, name, description, slide, dataEdits }) => ({
    id: slide.id,
    family,
    name,
    description,
    requiredSlots: componentSlots(slide),
    dataEdits,
    authoringNotes:
      'Native 1600 by 900 composition. Inherits the target theme and brand. Replace every slot, including repeated inputs. These are editorial variants of existing families, not additional ranked families.',
  }));
}
