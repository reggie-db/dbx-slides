# Business value slide components

Thirty editable Turboslide compositions for objectives, evidence, business value and decisions.
For authoring, install the [component skill](../../skills/dbx-slides-business-value/SKILL.md)
and read its compact catalog, selected input card and individual native slide. This directory
owns composition source, research metadata and the optional preview deck. The complete deck
is not required model context. The installable resources contain only reusable layouts and input guidance.

## Files

| File                              | Purpose                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| `deck/deck.json`                  | Complete native component deck in ranked order                                        |
| `deck/slides/<component-id>.json` | Independently reusable, editable native slide                                         |
| `slots.json`                      | Block IDs, slot names, native text pointers, and placeholder strings                  |
| `catalog.json`                    | Ranked source of truth, scores, merged aliases, sources, and constraints              |
| `brands/dbx-tools.json`           | Optional dbx-tools palette and native DM Sans preset                                  |
| `components.ts`                   | Native compositions, brand presets, and data-driven cost bridge                       |
| `generate.ts`                     | Regenerates preview fixtures, skill assets, input cards, presets and ranked reference |
| `resources.ts`                    | Derives skill discovery and input cards from the native compositions                  |
| `components.test.ts`              | Deterministic validation, geometry, generation, and arithmetic tests                  |

The JSON uses the existing Turboslide schema. It does not need a plugin, importer, HTML runtime,
or external CSS. Charts and tables stay native; the cost bridge uses editable boxes and labels
because the current chart owner has no waterfall kind. All artwork and logo slots are empty.
Import genuine approved assets if a deck requires them. Do not recreate identity marks.
Five optional [narrative recipes](../../skills/dbx-slides-business-value/references/recipes/index.json)
order component IDs for common objective, evidence, architecture, delivery and outcome reviews.
They do not add slide assets or a new action surface.

Four [editorial variants](../../skills/dbx-slides-business-value/references/editorial/index.json)
extend the existing families: ranked values, same-scale route comparisons, evidence and build
gates, and an inclusive-period delivery timeline. Their native slides and input cards ship in
the same skill. `editorial.ts` owns geometry and `editorial-resources.ts` derives their discovery
records. They use semantic colors and inherit the target deck's kit. They add no account facts
or brand assets. The [roadmap procedure](../../skills/dbx-slides-business-value/references/editorial/roadmap.md)
covers source estimates, overlapping totals, readiness evidence and pilot decisions.

## Choose by the decision

- Prove a result: `proof-scorecard`, `evidence-table`, `benchmark-chart`, `query-evidence`.
- Explain value: `cost-bridge`, `before-after`, `outcome-triptych`.
- Agree to a pilot: `success-contract`, `phased-plan`, `readiness-gate`.
- Explain the solution: `reference-architecture`, `quality-gate-flow`, `medallion-process`.
- Set priorities or responsibilities: `use-case-matrix`, `ownership-matrix`, `capacity-allocation`.
- Frame the discussion: `executive-summary`, `decision-close`, then the lower-ranked cover,
  divider, agenda, quote, and framework families when the narrative needs them.

The ranking is an editorial assessment of decision support and reuse. It is not measured
presentation effectiveness.

## Inspect and regenerate

From the repository root, with its Bun dependencies installed:

```sh
bun examples/databricks-sales-components/generate.ts
bun test examples/databricks-sales-components/components.test.ts examples/databricks-sales-components/editorial.test.ts
bun apps/cli/src/main.ts validate --deck examples/databricks-sales-components/deck
```

For headless rendering, use the existing installed browser configuration. Respect the shared
machine's render lock and do not overlap another browser run:

```sh
mkdir .turboslide/e2e.lock
# Release the lock even if rendering fails.
trap 'rmdir .turboslide/e2e.lock' EXIT
bun apps/cli/src/main.ts render all \
  --deck examples/databricks-sales-components/deck \
  --theme light,dark --out .turboslide/component-research/review
```

Do not modify the fixtures to author a presentation. Insert a selected slide into the target
through the native action surface, fill its slots, and verify that target. The generator only
creates repository fixtures. It is not a replacement for revisions, leases, or the dispatcher.

## Theme behavior

Components inherit semantic colors and fonts. `blue` is Turboslide's primary color role, so the
dbx-tools preset resolves it to the primary identity hue rather than a literal blue. Labels use `ink` or `ink-2`;
text on a filled `ink` band uses `paper`. No component geometry contains a literal font or hex.

The complete library deck defaults to `simple` without a brand override. Importing a slide
alone preserves the destination deck's theme and kit. To test a different theme's actual palette
and fonts on a deck that already has a kit, use `brand.reset`, then `deck.set /theme <id>`.
Changing `/theme` alone leaves brand overrides active. On managed hosts also inspect `brand.get`
for a deployment default before claiming the deck is unbranded.

Geometry is fixed on the native 1600 by 900 sheet. A theme change does not reflow a paragraph,
recompute a date interval, or repair a recolored external logo. Re-render after content, font,
appearance, or theme changes. See the [verification record](../../docs/research/databricks-sales-components/verification.md)
for tested combinations, and [branding gaps](../../docs/research/databricks-sales-components/branding-gaps.md)
for proposed owning-library extensions. The optional dbx-tools preset does not define a corporate standard. In particular, the dark pairing is an authored accessibility adaptation.
