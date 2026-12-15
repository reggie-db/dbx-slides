# Verification and theme behavior

## Editorial roadmap variants, 2026-12-11

The current `skills/dbx-slides-business-value/` also contains four editorial variants of
existing families: ranked values, route comparison, evidence/build gates and a numbered
delivery timeline. The skill includes an index, exact input cards, native slide resources
and a roadmap procedure. The resources contain no account facts or corporate artwork.
`editorial.ts` owns their geometry; the existing generator writes their installable records.
Quantitative boxes explicitly use zero padding so narrow marks retain their data scale.

The focused suite passes 19 Bun tests and 7 MCP Vitest tests. Coverage includes copying the
installed skill, discovering each variant through the native MCP skill tools, inserting
all four through the native dispatcher/file store, and resolving every required block slot.
Strict no-emit TypeScript checking includes the new sources and tests.

A populated 19-slide roadmap using these variants was reviewed at presentation scale and
refined through native writes to revision 92. A fresh Chromium run produced 38 records,
covering both appearances. It reports no page errors, console errors or overflow. Rendered
pixel lint, run from the render directory so screenshots resolve, reports no text overflow,
contrast findings or severity-3 findings. It still reports palette/type/line/rail notices,
missing license metadata on seven source brand assets, and the expected freeform/raster
notices. The two numerical contradiction candidates compare different staffing commitments
or staffing cadence with project duration. These results are not a zero-lint claim.

The native PDF export gate passed for all 19 pages at 960 by 540 pt, with searchable vector
text and geometry in bounds. The worst non-picture pixel difference from the web render was
0.176%, below the gate's 0.5% failure threshold. This was not a pixel-perfect export or PPTX
verification. Local target artifacts and diagnostics are under ignored
`.turboslide/racetrac/`; distributable account-specific outputs are under `output/racetrac/`.
No account content is installed with the reusable skill.

The final native bundle passes `inspectBundle` with revision 92, 19 slides, seven assets and
no validation issues. The inspection checks the manifest, entry digests, asset signatures and
document schemas without unpacking over the authored deck. Scoped formatting and
`git diff --check` pass. Project-docs lint still reports historical archive/path findings
outside this research topic.

This run does not replace the earlier library fixture/theme matrix with a new one. It verifies
the populated target, resource/schema portability and native discovery/insertion paths. Native
dbx-slides remains the composition and skill owner. Shared portable identity remains outside
the component resources. No sibling repository, running consumer, release or deployment was
changed.

## Current installable resources, 2026-12-09

The installable library now lives at `skills/business-value-slides/`, with 30 component
resources, exact input cards, five narrative recipes and theme/brand authoring guidance.
It contains no corporate product preset. The optional identity preset uses dbx-tools colors,
and the preview deck has no brand override by default. The research-only scoring and
provenance records are not included in the installed skill.

The current focused suite passes 13 Bun tests and 15 public-skill/docs-index Vitest tests.
The tests cover copying the whole skill into an isolated folder, local links, component
selection, slot pointers, prohibited wording, optional-brand synchronization, recipe
references, actual insertion of an installed narrative through the native dispatcher and
file store, and all-theme schema validation. Strict no-emit TypeScript checking, skill
frontmatter validation, formatting, generated-contract checks and `git diff --check` pass.

Fresh native Chrome rendering produced 120 records: all 30 current individual resource
files on `simple`, with no kit and with the optional dbx-tools kit, in light and dark.
Both configurations have zero page errors, console errors and reported overflow; fonts
report loaded (Inter without the kit, DM Sans with it). Local records, PNGs, contact sheets
and summary are under ignored `.turboslide/business-value-validation/`. All dbx-tools
contact sheets and representative no-kit sheets were visually inspected in both appearances.
This is fixture review, not a fully populated presentation or export verification.

Current static lint has only the 30 expected severity-1 `layout/freeform` notices.
No new rendered pixel-lint pass or full repository build was run. The project-docs lint
still reports historical archive/path findings outside this work, with none in the changed
research topic or decision. No running host, gallery, default template or sibling package
was changed. Distribution is pinned Git content independent of the application release.

## Earlier research snapshot

The results below describe the earlier branded fixtures before the content and identity
correction above. They are historical evidence, not fresh renders of the current resources.

Snapshot: 2026-12-09. These results concern the 30 unfilled native fixtures in
`examples/databricks-sales-components/`, not an authored customer deck, PPTX export, or a
deployed gallery.

## Source inspection

The read-only inventory covered 116 supplied design files and 18 current scratch manifests
(15 deck IDs, 569 slide references). The corporate archive contains 27 derivative HTML examples
and 11 PPTX files. Its two 98-slide corporate originals have identical SHA-256 hashes, so they
are one source for design evidence. [Coverage](coverage.md) records the disposition of all sources
and separates direct original, derivative kit, and scratch provenance.

LibreOffice 26.8.3.1 converted six selected original decks to PDFs. Their page counts were
corporate 98, PoC 25, reference 34, DAIWT 36, forum 26, and executive 40. The local research
folder contains montages of these selected original pages, not copies in the public component
library:

| Original               | Visually reviewed slide numbers       |
| ---------------------- | ------------------------------------- |
| Corporate              | 8-12, 15-22, 26-33, 35, 37-44, 46, 52 |
| PoC                    | 2-13, 16-17, 19-20, 22-23             |
| Reference architecture | 1, 4, 10, 15-19, 24, 26-27            |
| DAIWT                  | 1-3, 12-13, 16, 19-32                 |
| Forum                  | 4-21                                  |
| Executive events       | 1-8, 19-22, 32-33, 35-36              |

The source PPTX slide number, not the default PDF page index, identifies reference slides:
hidden slides required an explicit include-hidden conversion. Converter output is useful for
composition review but not proof of pixel-perfect source fidelity. The first conversion used
serif fallbacks; the final PDFs were checked with `pdffonts` after local fonts were installed.
All 27 HTML kit examples and every current Northstar (24) and American (12) scratch slide were
also visually reviewed. Other scratch decks were structurally inventoried, not each visually
reviewed. The independent-source count is smaller than the slide count.

## Native artifacts and renderer matrix

The library has 30 editable slide JSON files, one deck manifest, two native `BrandKit` presets,
a slot pointer map, and a ranked catalog. The fixtures use native text, shapes, rules, charts and
tables; no private artwork, customer statement, HTML slide, or rasterized composition is included.
The cost bridge is native boxes because the current chart owner has no waterfall kind.

| Configuration                 | Actual appearance render | Records | Font status        | Browser errors / overflow |
| ----------------------------- | ------------------------ | ------: | ------------------ | ------------------------: |
| Corporate kit on `simple`     | light, dark              |      60 | DM Sans loaded     |                     0 / 0 |
| Field kit on `simple`         | light, dark              |      60 | DM Sans loaded     |                     0 / 0 |
| No kit: `simple`              | light, dark              |      60 | theme fonts loaded |                     0 / 0 |
| No kit: `general-translation` | light, dark              |      60 | theme fonts loaded |                     0 / 0 |
| No kit: `swiss`               | light, dark              |      60 | theme fonts loaded |                     0 / 0 |
| No kit: `mint`                | light, dark              |      60 | theme fonts loaded |                     0 / 0 |
| No kit: `coral`               | light, dark              |      60 | theme fonts loaded |                     0 / 0 |
| No kit: `night`               | light, dark              |      60 | theme fonts loaded |                     0 / 0 |
| No kit: `slate`               | light, dark              |      60 | theme fonts loaded |                     0 / 0 |
| No kit: `sand`                | light, dark              |      60 | theme fonts loaded |                     0 / 0 |
| No kit: `signal`              | light, dark              |      60 | theme fonts loaded |                     0 / 0 |

Total: 660 local Chrome records, each with zero page errors, zero console errors, and zero
reported overflow. The no-kit cases remove the Corporate brand override before selecting a
theme; changing `/theme` alone would not actually test the theme palette or fonts. The corporate
and field cases keep the intended kit and therefore test its two appearances instead.
The local render contact sheets were inspected for all 30 Corporate components in both
appearances and representative Field, Sand, and Signal cases. Do not mistake a thumbnail review
or a zero-overflow record for an exhaustive contrast check of all 660 images.

The native validator reports zero errors and warnings for the 30-slide fixture deck.
The focused Bun suite passes ten tests covering catalog ordering, fixture synchronization,
slot pointers, actual dispatcher insertion and edit through a file store, semantic colors and
bounds, all native theme schemas, and cost-bridge arithmetic and finite geometry. The two Python
inventory tests pass. No customer deck was mutated.

On recovery, all 11 stored variant documents were compared with the current composition source,
and each expected slide/appearance record and PNG was checked. The existing renders were reused,
not described as a new browser run. Strict no-emit TypeScript checking of the example sources
and tests, focused formatting, generation, and all relative links in the new documentation pass.

During research recovery, the repository docs-index suite had three passing tests and one
failure because `docs/README.md` lacked entries for the already-tracked `archived/`,
`enhancements/`, `editor-host-bridge.md`, and `release-installation.md`. Release preflight
added those entries and all four docs-index tests passed. The broader project-docs lint
reported historical archive/path findings outside this bundle and none for this research
topic. These focused results do not constitute a passing repository-wide check.

## Lint findings and remaining limits

Current static lint has 30 severity-1 `layout/freeform` notices, one for each deliberately
positioned composition, and no other findings. An older local lint snapshot recorded two
cost-bridge label collisions and a copy finding. The unit label was moved, the kicker was
changed, and the current static lint no longer reports those defects.

The rendered linter needs its render directory to locate relative PNG names; otherwise it
falls back to the theme paper and can report false contrast findings on filled bands. When
run from the render directory, its GT-specific `lines/law` rule reports 36 severity-2 findings
on the intentionally colored Databricks accent rules and table separators in the light
appearance. These are not zero-lint results. The pixel-level rendered lint was not used as a
pass gate for a brand whose accent differs from the GT line roles. Contrast of the filled
governance bands was also inspected in the actual images.

Theme reuse is conditional: fixed freeform geometry does not reflow new text; target fonts,
default host kits, approved logos, longer claims, and modified data can change the result.
Numerical examples in the cost bridge and benchmark explain the layout only. Before presenting
a target deck, fill every slot, regenerate data-dependent geometry, validate and render that
deck in both appearances, inspect at presentation scale, and verify its export separately if
requested. The [agent guide](../../../examples/databricks-sales-components/AGENT-GUIDE.md)
describes the native action path and these checks.
