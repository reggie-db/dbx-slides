# Type scale and build helper

## Type scale

Sizes are for the 1600 by 900 sheet and come from the native ladder: 88, 72, 58, 44, 34, 26, 24,
22, 20. Weight stays at 400 or 500; the linter refuses heavier type. Emphasis comes from size and color.

| Text                                      | Size     | Weight |
| ----------------------------------------- | -------- | ------ |
| Cover title, one number that is the point | 88       | 500    |
| Main claim or quote on a color slide      | 72 or 58 | 500    |
| Headline                                  | 58       | 500    |
| Key figures in a row, large labels        | 44       | 500    |
| Row or column label, body with room       | 34       | 500    |
| Body                                      | 26 or 34 | 400    |
| Notes, units, footer                      | 22       | 400    |

## Margins

- Content runs from x 90 to 1510 and from y 170 to 780. Fill that area.
- The headline starts at y 66 and stays on one line. The footer sits at y 804: a hairline, the logo 38 high, the deck
  name, and the slide number at the right. Leave the footer off color slides.
- A photo fills a full side of the sheet, edge to edge, or is left out. Use `trim` or `position`
  so that no lettering or face is cut. Give photos and logos `mask: 'rect'` so they need no frame. Do not enlarge a photo beyond its pixels.

## Color

Use the primary color for the one thing that matters on a slide: a number, a bar, a row. Keep
everything else in ink and gray. A second color marks a target or goal and means the same thing
on every slide. On a primary or dark background all text is `paper` or white.

## Helper

Use this for catalog components only. Editorial layouts (ids starting with `editorial-`) and starter
templates already have room-scale geometry, so insert those without `fit` or the footer below.

Copy it into the program that builds the deck. `fit` moves a filled catalog slide to these
margins, spreads it over the content area, gives texts of the same rank the largest ladder size
that fits all of them and turns a small native table into readable rows. It returns native, editable blocks.
Fill the slide and recompute anything that shows data first, then call `fit`.

```js
const LADDER = [88, 72, 58, 44, 34, 26, 24, 22];
const lines = (b, size) =>
  b.text
    .split('\n')
    .reduce((n, part) => n + Math.ceil((part.length * size * 0.54) / b.pos.w || 1), 0);
const largest = (b, max) =>
  LADDER.find((n) => n <= max && lines(b, n) * n * 1.25 <= b.pos.h + 4) ?? 22;
const grow = (b, max, size = largest(b, max)) => {
  b.typography = { ...b.typography, size, leading: size > 44 ? 1.1 : 1.25 };
};
const label = (id, text, x, y, w, h, size, color = 'ink', weight = 400, align = 'left') => ({
  id,
  type: 'text',
  text,
  color,
  padding: 0,
  pos: { x, y, w, h },
  typography: { size, weight, align, leading: 1.25 },
});
const rule = (id, x, y, w) => ({
  id,
  type: 'rule',
  orientation: 'horizontal',
  color: 'hair',
  pos: { x, y, w, h: 2 },
});
function tableRows(t) {
  const total = t.columns.reduce((n, c) => n + c.width, 0);
  const step = t.pos.h / t.rows.length;
  return t.rows.flatMap((row, r) => {
    let x = t.pos.x;
    const y = t.pos.y + r * step;
    return [
      rule(`${t.id}-rule-${r}`, t.pos.x, y, t.pos.w),
      ...row.cells.map((cell, c) => {
        const w = (t.columns[c].width / total) * t.pos.w;
        const text = typeof cell === 'string' ? cell : cell.text;
        const b = label(
          `${t.id}-${r}-${c}`,
          text,
          x,
          y + 14,
          w - 24,
          step - 18,
          26,
          row.header ? 'ink-2' : 'ink',
          row.header || c === 0 ? 500 : 400,
          t.columns[c].align,
        );
        grow(b, 26);
        x += w;
        return b;
      }),
    ];
  });
}
function fit(slide) {
  const drop = ['kicker', 'accent-rule', 'header-rule'];
  const catalog = slide.slots.main.some((b) => b.id === 'kicker');
  const main = slide.slots.main.filter((b) => !drop.includes(b.id) && b.text?.trim() !== '');
  const body = main.filter((b) => !['headline', 'evidence-source'].includes(b.id));
  const top = Math.min(...body.map((b) => b.pos.y));
  const bottom = Math.max(...body.map((b) => b.pos.y + b.pos.h));
  const left = Math.min(...main.map((b) => b.pos.x));
  const sx = 1420 / (Math.max(...main.map((b) => b.pos.x + b.pos.w)) - left);
  const sy = catalog ? Math.min(1.45, 555 / (bottom - top)) : 1;
  const peers = {}; // texts of one size and weight stay one size
  for (const b of main) {
    const round = b.type === 'shape' && Math.abs(b.pos.w - b.pos.h) < 2;
    b.pos.x = 90 + (b.pos.x - left) * sx;
    b.pos.w *= round ? 1 : sx;
    if (b.id === 'headline' && catalog) Object.assign(b.pos, { y: 66, h: 92 });
    else if (b.id === 'evidence-source') Object.assign(b.pos, { y: 752, h: 36 });
    else if (catalog) {
      b.pos.y = 185 + (b.pos.y - top) * sy;
      if (b.type !== 'rule' && !round) b.pos.h *= sy;
    }
    if (b.type !== 'text') continue;
    const was = b.typography?.size ?? 26;
    const max =
      { 72: 88, 58: 72, 44: 58, 34: 44, 26: 34, 24: 34, 22: 26, 20: 26, 18: 22 }[was] ?? was;
    if (b.id === 'headline') grow(b, max);
    else (peers[`${was}-${b.typography?.weight ?? 400}`] ??= []).push([b, max]);
  }
  for (const group of Object.values(peers)) {
    const size = Math.min(...group.map(([b, max]) => largest(b, max)));
    for (const [b, max] of group) grow(b, max, size);
  }
  slide.slots.main = main.flatMap((b) => (b.type === 'table' ? tableRows(b) : [b]));
  return slide;
}
const footer = (n, name, logo) => [
  rule('footer-rule', 90, 804, 1420),
  {
    id: 'footer-logo',
    type: 'picture',
    asset: logo,
    mask: 'rect',
    pos: { x: 90, y: 826, w: 38, h: 38 },
  },
  label('footer-name', name, 146, 829, 750, 34, 22, 'ink-2'),
  label('footer-page', String(n).padStart(2, '0'), 1400, 829, 110, 34, 22, 'ink-2', 400, 'right'),
];
function onColor(slide, color) {
  slide.background = { color };
  for (const b of slide.slots.main) {
    if (b.type === 'text' || b.type === 'rule') b.color = 'paper';
    if (b.type === 'box') Object.assign(b, { fill: color, stroke: 'paper' });
  }
  return slide;
}
```

Turn the deck's own counter off when using this footer: `deck_brand_set` with `/counter/show`
false, and leave `/footer` unset. To make one figure the point of a slide, set its size to 88 and
give its box room. On color slides leave the footer off.
