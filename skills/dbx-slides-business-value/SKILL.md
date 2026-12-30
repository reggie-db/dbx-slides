---
name: dbx-slides-business-value
description: Display business value through editable slide components for objectives, outcomes, cost changes, evidence, implementation plans and decisions. Use with a native Turboslide or dbx-slides action connection, not for application UI.
---

# Business value slides

Use individual resources, not the complete preview deck, to author a presentation.
All paths below are relative to this skill. No repository checkout is needed to read them.

## Select a component

1. Start with [references/editorial/index.json](references/editorial/index.json): twenty room-scale
   layouts with color fields, large figures, charts, a waterfall, a priority map, picture pages and
   timelines. Use these for most slides. Read [references/catalog.json](references/catalog.json) for
   subjects they do not cover, such as architecture, semantic models, query evidence and ownership.
2. Choose by the audience's decision and the shape of the data. Read only that entry's `card` and `slide`.
3. The card lists exact block pointers for required slots, data edits and constraints.
   A repeated prompt is a separate input at each block/pointer pair.
4. Read [references/authoring.md](references/authoring.md) for native insertion and brand handling.
   For theme structure, typography and shape rules, read [references/themes.md](references/themes.md).
5. When the host supplies a researched portable brand, read
   [references/portable-brand.md](references/portable-brand.md) before applying any field.

For a multi-slide narrative, read the compact [recipe index](references/recipes/index.json)
and then one selected recipe. Each step names a component ID in the catalog; recipes are
planning resources, not completed decks.

For a roadmap built from an existing plan, follow [the roadmap procedure](references/editorial/roadmap.md)
to preserve estimate status, overlapping totals, readiness dates and experiment gates.

## Use the native tools

- Discover the target server's real actions. Catalog entries are resources, not MCP tools.
- Read the explicit target deck, section and current `baseRevision` before writing.
- Insert the native slide with `slide.insert` / `deck_insert_slide`; use `block.set` /
  `deck_update_block` for slots and `chart.setData` for chart series.
- Pass `targetDeck` on each MCP call when the discovered schema supports it. Creation does not
  change the session default. Never stage content in an unrelated bound deck.
- Keep the target theme and brand unless a change was requested. An optional
  [dbx-tools preset](references/branding.md) is available.
- Treat all data-dependent geometry as unfinished until recomputed from approved inputs.
  If the needed operation is unavailable, choose a simpler native component.

## Completion

Every intended slide is on the requested deck, every slot and instructional value is resolved,
native validation passes, and the actual target renders have been inspected in both appearances.
Report the verified revision and any export or evidence limits. Installation is not permission
to change a server default, share a presentation, or modify an existing deck.
