---
topic: databricks-sales-components
created: 2026-12-09
status: settled
freshness_window: source snapshot and native engine revision
---

# Research plan

## Question and deliverables

Which source-backed visual components help Databricks sellers explain value, evidence,
architecture and a buying decision, and how can agents reuse them as editable Turboslide slides?
Deliver a deduplicated scored catalog, native component library, usage guidance, theme matrix,
and a prioritized dbx-tools branding extension list.

## Scope and source order

1. Official material supplied in `/Users/reggie.pierce/Documents/design` (the actual location
   found for the requested `~/design`). Treat official status as user-supplied provenance,
   not independently verified publication authority.
2. Current deck manifests and slides in `/Users/reggie.pierce/Projects/scratch/turboslide`.
3. Existing Turboslide schema, renderer, validator, actions, import and theme APIs and current
   dbx-tools branding owner. Reuse these, not a new slide schema or rendering engine.
   Exclude version histories, dependency fixtures, customer-specific artwork and claims from the
   reusable library. Preserve private originals and intermediate renders in ignored local scratch.
   Do not infer whether an LLM authored a source. Score distinctive design specificity instead.

## Passes and stopping conditions

- Pass 1: inventory every supplied design file and current scratch deck; hash sources; extract
  slide/component metadata, text and previews. Check installed converters before installing.
- Pass 2: render and visually inspect official component families and representative scratch
  slides, then inspect high-value candidate detail. Record page/object evidence, not just titles.
- Pass 3: deduplicate by communication task, data topology and geometry. Rank with explicit
  weighted sales usefulness, repeat utility, ROI clarity, design specificity and portability.
- Pass 4: implement the ranked reusable families using native editable blocks; validate and
  render in light/dark plus distinct native theme families. Inspect all resulting components.
  Stop after every discovered source has a recorded disposition, every ranked family has source
  locations and one editable artifact or an explicit blocker, and validation/theme findings are
  recorded. No claim to exhaustive visual inspection of every scratch slide or every brand asset.

## Evidence standard and freshness

Historical source snapshot verified 2026-12-09. Official HTML/ODP render + extracted structure
is primary evidence of design, not evidence of customer ROI. Multiple decks from Databricks
are one independence group. Ranking is an interpretation, not measured sales effectiveness.
Hypotheses and counter-evidence capture non-portable artwork, inaccessible color combinations,
and generic layouts that are useful but not visually distinctive.
Recheck on source hash, engine schema, font or branding release changes, not by arbitrary age.

## Promotion targets

- `docs/research/databricks-sales-components/`: evidence, ranking and branding gaps.
- `examples/databricks-sales-components/`: source-controlled native editable artifacts and guide.
- Existing `skills/presentation-design/`: link to component selection/agent procedure.
- `docs/README.md` and research catalog: navigation. No release or sibling repo modification.
