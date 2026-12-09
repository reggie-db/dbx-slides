# Authoring with the sales components

Use this guide with the [catalog](catalog.json), the selected component card, and its native
slide under `assets/slides/` relative to the skill root. The connected server's discovered
action contracts take precedence over examples here. No other skill or repository is required.

## 1. Choose and supply evidence

Choose the highest-ranked family that expresses the decision. Supply the audience, one
principal message, baseline, target or observed result, units, denominator, period, source,
conditions, owner, and decision date as applicable. An empty input is a missing fact, not
permission to invent one. Avoid repeating the same three-card composition throughout a deck.

The library preserves no customer facts. The cost bridge and benchmark have instructional
indexed data so their geometry is inspectable. Replace both series/geometry and labels before
presentation. Removing the note or changing the headline does not turn that data into evidence.
Attribution and permission are required for quotes, logos, screenshots, and external benchmarks.

## 2. Read the target and insert natively

1. Read `deck.info`, `slide.list`, `brand.get`, and a neighboring `slide.get`. Keep the target's
   visual language unless changing its brand was requested.
2. Use the current revision returned by the target. Choose a section, insertion anchor, and
   unique slide ID. Preserve stable IDs on subsequent writes.
3. Load the selected slide JSON, change its `id` and title to the target topic, and call
   `slide.insert` (`deck_insert_slide` over MCP) with `{sectionId, after?, slide, baseRevision}`.
   Over HTTP, use `POST /api/actions/slide.insert?deck=<target>` with an authenticated native
   connection and `x-turboslide-author: agent:<runId>`.
4. If the library has already been registered as a source deck on that same server, use
   `slide.import` (`deck_import_slides`) with its source deck ID and selected slide IDs instead.
   This copies referenced assets and resolves slide ID collisions. A repository path is not a
   source deck ID. Slide import does not replace the target's theme or brand kit.
5. Before multiple edits, acquire the native slide lease. Use each returned revision for the
   next write. Resolve 409 conflicts by rereading and coordinating; do not silently force them.

With an installed dbx-slides CLI, insert the selected resource into an existing deck and section:

```sh
dbx-slides slide insert \
  --deck /path/to/target --section section-id --after anchor-id \
  --author agent:component-author \
  --file /path/to/installed-skill/assets/slides/proof-scorecard.json
```

That example uses the fixture's ID. If it is already present, prepare an input copy with a new
ID first, or use the native import/duplicate path. Do not overwrite an existing deck's files.

## 3. Fill slots without replacing the structure

The selected card's `requiredSlots` identifies each placeholder by block ID, native slot,
and JSON pointer into that block. Use `block.set` (`deck_update_block`) to change the pointed field. Table cells have
pointers under `/rows/<row>/cells/<column>`; they are not separate text blocks. Placeholders with
the same text in different blocks are distinct inputs. A global string replacement can corrupt
an unrelated metric or source and should not be the default.

After filling slots, search the slide JSON for `{{`. Resolve every remaining placeholder. Keep
text within its allocated measure; shorten or split content before shrinking it. The fixtures
are layout components, not completed presentation copy.

### Data and geometry that require more than text replacement

| Family                                              | Required work                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cost bridge                                         | Recompute native boxes and labels from the actual cumulative costs, then insert/replace through native actions. Repository maintainers can use `costBridge(baseline, changes, unit)` in the composition source; an installed skill does not include that development runtime. If the geometry cannot be computed reliably, use the evidence table. Values are signed, one to four changes; positive costs remain visible. Baseline plus all changes equals proposed cost. Include period, scope, transition costs, and assumptions. A cost reduction alone is not full ROI. |
| Benchmark                                           | Set native categories and series with `chart.setData`; state unit, direction, workload, configuration, and equal denominators. The example is an index, not a Databricks performance claim.                                                                                                                                                                                                                                                                                                                                                                                 |
| Phased plan                                         | Compute bar positions and widths from actual start/end intervals on one common scale. Current bar widths are layout placeholders, not durations. Update dates and exit gates together.                                                                                                                                                                                                                                                                                                                                                                                      |
| Capacity allocation                                 | Fill the editable allocation table with effort/capacity inputs on one common unit and period. Verify that the rows sum to the displayed total.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Use case matrix                                     | Score named value and feasibility criteria. Value increases upward; feasibility increases rightward. Top-right means high value and high feasibility.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Architecture, lineage, quality flow, semantic model | Preserve directed connections and the meaning of shared bands. Reposition connections when moving nodes. The semantic-model example is a linear relation chain, not an ERD with encoded cardinalities.                                                                                                                                                                                                                                                                                                                                                                      |
| Success contract, readiness gate                    | State observed evidence, thresholds, owners, and the expand/revise/stop decision rule. Targets do not become measured results.                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## 4. Select a kit or preserve the target theme

The Corporate and Field JSON files under `assets/brands/` are native `BrandKit` records, not CSS. On an existing deck,
apply approved fields with `brand.set` and its native pointers. There is no invented whole-kit
upload command. For example, set `/fonts/display`, `/fonts/text`, and each
`/colors/<appearance>/<role>` through that action. Native `brand.reset` removes overrides.

For an explicitly requested full theme switch, reset the prior kit, then set `/theme` using a
value returned by `theme.list`. Retain any requested logo/frame choices separately. Check the
managed deployment's default kit as well. Do not claim brand/theme neutrality merely because
geometry uses tokens. Validate contrast in both appearances and confirm actual loaded fonts.

DM Sans is in the native font catalog. The supplied guidance's DM Mono is not currently a native
font ID; query the current `font.list` before use. Do not set an unavailable CSS family and claim
its bytes were embedded. Product and corporate marks must come from approved assets through
`asset.add`/native logo workflows. Do not redraw, recolor, rotate, or infer missing dark variants.

## 5. Verify the authored deck

- Run native validation. Fix unknown fields and broken references.
- Render light and dark with the target's actual theme, kit, and fonts. Use the host's supported renderer and coordinate any shared local browser-test lock. Inspect all authored slides at presentation scale, not just thumbnails.
- Review overflow, collisions, contrast, labels, connectors, font loading, and business meaning.
- Run native lint with those render records. Review every defect, including severity 1 overlap
  findings. Generic `layout/freeform` notices are expected for these positioned compositions.
- Confirm there are no slots, instructional numbers, unsupported claims, or unintended logos.
- If export is requested, inspect the exported output too. A render pass is not PPTX verification.

For gallery registration, use the existing `template.create` action after the library is a deck
in the target store. Do not edit `templates.json` directly. Installing this skill does not register gallery templates or change a running server's default template.
