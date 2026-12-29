---
name: dbx-slides-authoring
description: Create or revise editable dbx-slides decks through native MCP actions. Use for selecting the correct deck, reusing templates and brands, batching reads, sequencing revisioned writes and verifying the delivered result without browser automation.
---

# dbx-slides authoring

Use the connected server's discovered schemas (`dbx-slides-api`). Hosts may prefix tool names.

## Plan and select

1. For a new deck, call `deck_list_templates` first. Match the story and slide limit. Start with
   `deck_create({ name, from })` using the chosen id. If none fits, say why and use `blank`.
2. For new decks and redesigns, read `dbx-slides-create`, `dbx-slides-presentation-design` and
   `dbx-slides-business-value`. Use `read_skill_file` with `name: "dbx-slides-business-value"`
   and `path: "references/catalog.json"`, then `references/recipes/index.json` and a fitting recipe.
   Use catalog components for most slides. Read their cards and native slide JSON; fill matching
   template slides in place instead of hand-composing text layouts. Replace every `{{slot}}`.
3. Creation does not retarget the session. Pass the returned deck id as `targetDeck` on every
   deck call when supported. Confirm `deck_get_info({ targetDeck })` before the first edit.
   Never stage changes in an unrelated deck. Preserve the existing brand unless asked to change it.

## Apply the requested brand

- Read the host's saved brand kit and `deck_brand_get`. Apply approved color roles and faces with
  `deck_brand_set` using `deck_fonts_list` for supported fonts. Check both appearances.
- Add the approved logo and relevant imagery with `deck_asset_add`. Supply a unique `id`, `role`,
  `alt`, `sourceUrl` and `license` from the source, plus `file` as a PNG, JPEG, WebP or
  GIF data URL (not SVG), a file reference the host returned for a saved image, or `url` on an
  allowlisted HTTPS host. Never invent or redraw a logo. Report missing artwork in chat. Reread
  the revision after each addition.
- A logo alone is not imagery. When the saved kit or the user supplies product, app or place
  images, add at least one and give it a picture block on the cover or a content slide. Keep its
  aspect ratio and crop nothing that carries text. If none is usable, say so in chat.
- A small raster mark suits the footer. Do not scale an image past its own pixel size; choose a
  larger source from the kit for the cover.
- Place imagery in picture blocks. On starter covers, insert a logo picture after `cover-panel`
  at its original aspect ratio. On title slides set `/mark` to `{kind: "picture", assetId}`.
  For a recurring logo set `/footer` to `{logo: "picture", assetId}` preserving any footer text.

## Edit the actual target

- Batch independent reads. Combine related same-slide mutations in `deck_update_slide`, await it
  and carry the returned revision as `baseRevision` into the next write. On conflict reread.
- Preserve ids, required fields and unrelated metadata. Revise in place; never restore to retry.
- When asked to invent content, mention it in chat. Unless requested, keep “fictional”,
  “illustrative”, “unofficial” and similar disclaimers off slides and out of deck names.
- See [references/workflow.md](references/workflow.md) and [references/batching.md](references/batching.md).

## Completion

Validate and lint the final revision with `dbx-slides-verify`. Call `deck_render` for 2 to 4 slides
at a time in one theme. Inspect every returned image. For `deck_sheet` use that same batch before
the next render. Repeat in the other theme. Fix clipping, contrast and layout issues and inspect
fresh renders before reporting completion. State any review or export gaps.
