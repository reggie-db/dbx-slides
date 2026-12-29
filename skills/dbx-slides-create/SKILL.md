---
name: dbx-slides-create
description: Create and revise editable dbx-slides using native layouts, blocks, stable ids and revisioned actions. Use for slide content that must preserve the target deck's theme, brand and structure.
---

# dbx-slides create

Author native slide objects, not screenshots or a second document format. Inspect the target
presentation, its theme, existing slides and available layouts before choosing a composition.
Use `dbx-slides-authoring` for explicit targeting and ordered multi-slide writes.

## Structure

- Read [references/grammar.md](references/grammar.md) for the native slide kinds, layouts,
  block shapes, text rules and lint findings. Its GT-theme plate rules apply to that theme;
  do not apply its logo, colors or visual identity to another deck.
- For a new deck, call `deck_list_templates` and pass a suitable `from` to `deck_create`.
  If none fits, explain why. Read `dbx-slides-business-value`'s `references/catalog.json` and
  recipe index. Use its native components for most slides and apply the saved kit and artwork
  as described in `dbx-slides-authoring`. Never draw a substitute logo.
- For a redesign, read the presentation-design layouts and selected component resources first.
- Give slides stable slug ids; address blocks by `slideId#blockId` and fields by JSON pointer.
  Preserve ids, required fields, existing assets and unrelated `ext` metadata when revising.
- Keep text, images, charts, tables and diagrams editable as supported native blocks. Use
  the current action schema to insert or update them; only use an HTML escape when the native
  model cannot express the content and explain the limitation.
- The `freeform` layout carries positioned blocks on the 1600 by 900 sheet. Use a shared layout
  where it expresses the relationship; choose freeform for compositions that need manual placement.
  Re-measure content after font or layout changes.

## Applying

Use `dbx-slides-api` to discover the actual connected tools. Use `slide.insert`, `slide.update`
or `block.set` with the current `baseRevision` through the native dispatcher. Over MCP the
corresponding discovered tools include `deck_insert_slide`, `deck_update_slide` and
`deck_update_block`; a host may add a prefix. Creation does not retarget the session, so
pass `targetDeck` only when declared and confirm the target before writing. Batch related
same-slide mutations and carry each returned deck revision to the next write.

Resolve all placeholders and illustrative data, including chart series and geometric proportions.
Recompute data-dependent geometry from approved inputs; if the server cannot do so, use a
simpler native layout rather than preserving false values. Preserve units and dates.
For requested invented content, disclose it in chat. Omit disclaimers from slides and deck names
unless the user requests them.

## Completion

Run native validation, render the intended slide in supported appearances and lint at its final
revision. Inspect the result at presentation scale, including overflow and text fit. Use
`dbx-slides-verify` for full review and export checks before reporting the deck complete.
