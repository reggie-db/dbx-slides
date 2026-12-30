---
name: dbx-slides-presentation-design
description: Design and refine editable presentation slides with clear reading order, native layouts, semantic color roles, deliberate typography, useful charts, and reusable components. Use for deck composition and visual review, not application screens or private brand systems.
---

# Presentation design

## Compose the slide

1. Read the deck, its brand kit and adjacent slides. For new decks, call `deck_list_templates`.
   Start from a fitting template or explain why none fits. Use `dbx-slides-authoring` for targeting.
2. Read [references/layouts.md](references/layouts.md) and the `dbx-slides-business-value`
   editorial index, catalog and recipe index. Use native components for most slides.
   Read each chosen input card and slide JSON. Use freeform geometry only where needed.
3. Sketch the sequence before writing. Pair each claim with a component, image or data exhibit and
   record its visual focus. Use at least four relevant families, ten in a deck of fifteen slides, and
   avoid adjacent layouts from the same family. Give a comparison, plan and proof different shapes.
   Preserve one alignment and type system across them.
4. Take most slides from the editorial layouts. Alternate full color fields with light evidence pages:
   about one slide in three carries a color field, never two in a row except by intent. Give one slide
   a figure of 200 px or more, one a native chart. Use real photographs in photo layouts, on two or three slides of a long deck.
   Never run three white slides together. To invert a light layout set `background` to `blue`, text and
   rules to `paper`, the key mark to `accent` and other marks to `paper`.
5. Apply the saved kit with `deck_brand_set`. Import the real logo and relevant imagery with
   `deck_asset_add`, record source and license, and place them visibly. Never invent or redraw a logo.

## Preserve meaning and editability

- Keep text, tables, chart data, diagrams and shapes editable. Do not flatten a slide to hide
  layout problems or turn a slide-sized screenshot into the design.
- Resolve colors through semantic roles. Pair each surface with readable text and separators.
  Use the brand's typeface files or catalog fonts, and remeasure after font changes.
- Preserve claims, units, denominators and artwork during style changes. If the user asks for
  invented content, say so in chat. Omit disclaimers from slides and names unless requested.
- Prefer one chart that answers one question. Label important values, units and periods.
  Use a table or sentence when it communicates the evidence more directly.

## Review the result

- Render the cover and representative dense, quantitative, timeline and closing slides early.
- Inspect the actual `deck_render` images for every finished slide in batches of 2 to 4, one theme
  at a time. Check both appearances for overflow, collisions, alignment, contrast, fonts, image
  aspect ratios, consistency, copy and accuracy. Fix issues and inspect fresh renders.
- Check the contact sheet for a clear focal point, distinct silhouettes and an intentional rhythm.
  Tie findings to slide and object ids. State any remaining limitations explicitly.

## Completion

Check native validation, the final rendered revision and any requested export. Confirm the
intended hierarchy is visible at presentation scale and the document remains editable.
