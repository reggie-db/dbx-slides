---
name: dbx-slides-presentation-design
description: Design and refine editable presentation slides with clear reading order, native layouts, semantic color roles, deliberate typography, useful charts, and reusable components. Use for deck composition and visual review, not application screens or private brand systems.
---

# Presentation design

## Compose the slide

1. Read the deck, its brand kit and adjacent slides. For new decks, call `deck_list_templates`.
   Start from a fitting template or explain why none fits. Use `dbx-slides-authoring` for targeting.
2. Read [references/layouts.md](references/layouts.md) and the `dbx-slides-business-value`
   `references/catalog.json` and recipe index. Use native components for most slides.
   Read each chosen input card and slide JSON. Use freeform geometry only where needed.
3. Give each slide one message and a clear reading order. Cut repeated copy before shrinking type.
   Align the grid, spacing and recurring metadata. Vary layouts with the information rather than
   repeating a card grid. For redesigns pick three to five related families before writing.
4. Use editorial variants for ranked value, comparisons, evidence gates and timelines. A reference
   deck guides pacing and hierarchy; its identity and claims do not transfer.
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
- Tie findings to slide and object ids. State any remaining limitations explicitly.

## Completion

Check native validation, the final rendered revision and any requested export. Confirm the
intended hierarchy is visible at presentation scale and the document remains editable.
