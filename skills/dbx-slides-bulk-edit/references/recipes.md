# Bulk editing programs

The names below are native tool names. A host may add a prefix, so use the names it discovered.
Each program works on one confirmed `targetDeck`.

## Add a section

Add the empty section where it belongs, then insert its slides in order.

```js
const info = await deck_get_info({ targetDeck });
let { revision } = info;
let sections = info.sections.map(({ id, name, slides }) => ({
  id,
  name,
  slideIds: slides.map((s) => s.id),
}));
const at = sections.findIndex((s) => s.id === afterSectionId) + 1;
const section = { id: 'pilot-results', name: 'Pilot results', slideIds: [] };
sections = [...sections.slice(0, at), section, ...sections.slice(at)];
({ revision } = await deck_set_sections({ targetDeck, sections, baseRevision: revision }));

const failed = [];
let after;
for (const slide of slides) {
  try {
    const result = await deck_insert_slide({
      targetDeck,
      sectionId: section.id,
      slide,
      baseRevision: revision,
      ...(after ? { after } : {}),
    });
    ({ revision } = result);
    after = slide.id;
  } catch (error) {
    failed.push({ id: slide.id, error: String(error).slice(0, 300) });
  }
}
return { revision, failed };
```

Choose slide ids the deck does not use. A slide of kind `opener` starts a section by itself, so do
not insert one into the section you just added.

## Bring in slides, or combine decks

To combine decks without changing any of them, copy the main one first and use the copy as the
target. Skip the other decks' covers, agendas and closing slides unless the request wants them.

```js
const { sections } = await deck_get_info({ targetDeck: sourceDeckId });
const slideIds = sections
  .flatMap((s) => s.slides.map((x) => x.id))
  .filter((id) => !skip.includes(id));
const result = await deck_import_slides({
  targetDeck,
  sourceDeckId,
  slideIds,
  sectionId: section.id,
  baseRevision: revision,
});
return { revision: result.revision, renamed: result.renamed, assets: result.assets };
```

The import is one write: either every slide arrives or none does. Images come with the slides. A
different image under an id the target already uses gets a new id, and the imported slides use it.

After importing, read the new slides together and settle what the decks disagree on: figures, names,
terms and dates. Ask, or say which source you followed. Then restyle them to match.

## Reorder sections

```js
const byId = Object.fromEntries(sections.map((s) => [s.id, s]));
const next = order.map((id) => byId[id]);
const ids = (list) =>
  list
    .flatMap((s) => s.slideIds)
    .sort()
    .join();
if (ids(next) !== ids(sections)) throw new Error('A slide would be lost');
await deck_set_sections({ targetDeck, sections: next, baseRevision: revision });
```

## Apply one change to many slides

```js
const changed = [];
for (const slideId of slideIds) {
  const { slide } = await deck_get_slide({ targetDeck, slideId });
  const before = JSON.stringify(slide);
  change(slide);
  if (JSON.stringify(slide) === before) continue;
  ({ revision } = await deck_replace_slide({ targetDeck, slideId, slide, baseRevision: revision }));
  changed.push(slideId);
}
return { revision, changed };
```

For a new figure, first list every slide whose text, table, chart data or notes state the old one,
including totals and percentages derived from it. Change the data behind a chart and any bar drawn
to scale, not only its label.

## Check after the last write

Return only what needs work. The full findings of a large deck can be hundreds of kilobytes.

```js
const { ok, issues } = await deck_validate({ targetDeck });
const { items } = await deck_lint({ targetDeck, slideIds: 'all' });
const fix = items
  .filter((f) => f.severity === 3 || f.rule === 'copy/empty-placeholder')
  .map(({ rule, slideId, blockId, proposal }) => ({ rule, slideId, blockId, proposal }));
const others = {};
for (const f of items) if (f.severity < 3) others[f.rule] = (others[f.rule] ?? 0) + 1;
return { ok, issues, fix, others };
```
