---
name: dbx-slides-verify
description: Verify a dbx-slides deck by inspecting native validation, lint findings, rendered slides and requested exports. Use before reporting a slide or deck complete, and distinguish programmatic checks from visual review.
---

# dbx-slides verify

Check the actual target deck after its final write. Name the target id and verified revision;
do not combine evidence from different revisions. Discover the current service's available
verification tools and schemas rather than assuming every export or page tool exists.

## Evidence

1. Run native validation and lint on the final deck. `turboslide lint <ids|all> --json`
   returns structured `Finding` records; a severity 3 finding blocks completion. Do not
   filter findings or put new failures on a known-findings list to make the gate pass.
2. Render the relevant slides in the supported light and dark appearances. CLI renders
   (`turboslide render <ids|all> --theme light,dark --out preview/ --json`) include image
   paths and `RenderRecord` geometry, font status, page errors and overflow. Over MCP,
   discover `deck_render`, `deck_sheet` and `deck_lint` where implemented. Check the
   returned `isError` before interpreting a result.
3. For a contact sheet, read `sheet-<theme>.json` or the MCP cell map first, then address
   rendered slides by id. Inspect text fit, bounds, collisions, contrast, alignment, image
   aspect ratios, chart labels, units and unsupported fonts/assets. A successful action or
   render timestamp is not a visual inspection.
4. For a deeper review, `turboslide judge bundle --out .turboslide/judge --json` packages
   images, sheet maps, lint and document evidence. `scripts/judge-loop.mjs` runs the named
   lenses, skeptics and gate when available. Only `--fix` writes; rerender and relint after
   an authorized fix. Read [references/verification.md](references/verification.md) for the
   action and finding tables and lens instructions.
5. For a requested export, inspect the actual artifact and its report. For PPTX, use
   `turboslide export pptx --mode flatten --theme both --verify` and
   `turboslide export check <file.pptx>` when available. Check `passed` and
   `geometryInBounds`; reserve a `perfect` claim for a report that says `perfect`.
   `includeSkipped` and `includeNotes` affect what the artifact contains.

## Judging

- Read geometry, fonts, page errors and lint before looking at pixels; inspect the images too.
- Review one lens at a time: layout, visual consistency and dark mode, copy and case,
  accuracy, completeness and art direction. Tie actionable findings to slide ids and blocks.
- When branding changed, compare the saved kit, imported assets, loaded fonts, and rendered
  appearances with the selected source package. A matching logo does not verify the palette or type.
- Apply supported mechanical fixes (`turboslide fix <ids>`) only when edits are authorized; rerun verification at
  the new revision. An overflow or unresolved severity 3 finding remains a failure.

## Completion

Report which final-revision checks passed, which rendered slides were actually inspected, and
whether each requested export was opened and verified. Programmatic validation, visual review
and user acceptance are separate states. Name any unavailable capability or pending review.
