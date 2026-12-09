# Source coverage and deduplication

Snapshot: 2026-12-09. Requested `~/design` resolved to
`/Users/reggie.pierce/Documents/design`. Scratch scope was current native manifests under
`/Users/reggie.pierce/Projects/scratch/turboslide/decks`, including templates and user copies,
excluding histories/dependencies. This is a local design study, not external competitive research.

## Inventory

- 116 supplied design files: 111 TTH demo/support files, two design archives, two ODP decks,
  and one Confluence/MIME HTML export named `.doc`.
- Corporate archive: 872 non-directory entries, 27 HTML component examples, and 11 PPTX files.
  The two 98-slide corporate originals are byte-identical and count once for design evidence.
- DuBois archive: 110 entries including 36 HTML decks; triaged as product UI/internal material,
  not exhaustively visually reviewed or copied.
- Scratch: 18 current manifests representing 15 distinct deck IDs and 569 ordered slide
  references. No missing referenced slide files. Repeated manifests/templates are not new decks.
- Fingerprints found 160 repeated-content groups and 114 same-geometry groups. These are
  inventory aids, not counts of distinct communication patterns or independent sources.

The read-only standard-library inventory records hashes, block types, bounds/topology fingerprints
and archive membership without emitting customer slide text, notes, version history, or asset
bytes. Full inventory and source renders stay in ignored local research scratch.

```sh
python3 scripts/research/inventory-sales-design.py \
  --design /Users/reggie.pierce/Documents/design \
  --scratch-decks /Users/reggie.pierce/Projects/scratch/turboslide/decks \
  --out .turboslide/component-research/inventory.json
```

## Disposition by source

| Source                                                       | Scope of review                                                                                                                   | Disposition                                                                                               |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [Corporate original](sources/corporate.md), 98 slides        | Complete package/text inventory; selected guidance, cover, columns, cards, tables, timeline/Gantt and architecture pages rendered | Primary layout structure; old palette kept distinct from current supplied guidance                        |
| Duplicate corporate original, 98 slides                      | SHA-256 equals `template.pptx`                                                                                                    | Exact duplicate, not a second source                                                                      |
| [PoC](sources/poc.md), 25 slides                             | Complete package/text inventory; business goals, acceptance, evidence, plan and composition pages rendered                        | Primary source for sales proof/acceptance                                                                 |
| [Reference](sources/reference.md), 34 slides                 | Complete package/text inventory, selected architecture pages rendered; hidden-slide export needs explicit inclusion               | Primary architecture/medallion source, simplified as native blocks                                        |
| [Executive](sources/executive.md), 40 slides                 | Complete package/text inventory; selected cover/divider, quote, framework and timeline pages rendered                             | Confirms event-oriented variants                                                                          |
| [DAIWT](sources/daiwt.md), 36 slides                         | Complete package/text inventory; selected covers, quotes, cards, dividers, columns and evidence pages rendered                    | Confirms official-priority component recurrence                                                           |
| [Forum](sources/forum.md), 26 slides                         | Complete package/text inventory; selected columns/statements/cards/evidence/table/timeline pages rendered                         | Confirms official-priority component recurrence                                                           |
| [AI Days mini](sources/ai-days-mini.md), 7 slides            | Hashed and structurally inventoried                                                                                               | Variant; no new family promoted or complete visual-review claim                                           |
| [AI Days variant 1](sources/ai-days-variant-1.md), 24 slides | Hashed and structurally inventoried                                                                                               | Variant; no new family promoted or complete visual-review claim                                           |
| [AI Days variant 2](sources/ai-days-variant-2.md), 24 slides | Hashed and structurally inventoried                                                                                               | Variant; no new family promoted or complete visual-review claim                                           |
| [AI Days variant 3](sources/ai-days-variant-3.md), 14 slides | Hashed and structurally inventoried                                                                                               | Variant; no new family promoted or complete visual-review claim                                           |
| [Untitled 4](sources/untitled-4.md), 2 slides                | Hashed and structurally inventoried                                                                                               | No new ranked family promoted                                                                             |
| [Untitled 7](sources/untitled-7.md), 4 slides                | Hashed and structurally inventoried                                                                                               | No new ranked family promoted                                                                             |
| [Corporate HTML kit](sources/corporate-kit.md)               | All 27 examples rendered and inspected                                                                                            | Derivative mechanisms marked `kit`, not silently attributed to original PPTX                              |
| [Brand guide](sources/brand-guidance.md)                     | Decoded HTML text/metadata and local supplied font availability                                                                   | Corporate/Field distinction, type and asset rules                                                         |
| [DuBois](sources/dubois.md)                                  | Manifest/README and archive inventory                                                                                             | Product UI/internal/customer content excluded                                                             |
| [TTH](sources/tth.md)                                        | File/format inventory                                                                                                             | Demo application and support assets excluded                                                              |
| [Scratch Northstar](sources/scratch-northstar.md), 24 slides | Every current slide rendered and inspected                                                                                        | Lower-priority source of operationally specific patterns                                                  |
| [Scratch American](sources/scratch-american.md), 12 slides   | Every current slide rendered and inspected                                                                                        | Lower-priority cross-checks, no copied customer content                                                   |
| Remaining scratch manifests                                  | Current slide/block/hash inventory                                                                                                | Title-only starters, fixtures, GT templates, and repeated derivatives; no independent visual-review claim |

Exact selected original slide numbers and conversion limitations are in [verification](verification.md).
Every inventoried source has a disposition; not every file was visually inspected.

## Deduplication

Deduplicate in this order: exact file hash, current slide-content fingerprint, geometry/topology,
then manual comparison of the communication task and input contract. A content fingerprint
ignores slide ID/notes/version metadata but retains business content; identical geometry alone
never proves equivalent meaning. Do not count theme or logo swaps as a new pattern.

| Merged                                             | Kept distinct and reason                                                                                                                                                                  |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two-column, current/future, paired columns         | Before/after needs matched rows; generic evidence-panel supports an asymmetric proof artifact.                                                                                            |
| KPI dashboard and success measures                 | Proof scorecard shows observed metrics; success contract defines thresholds and owners; readiness gate decides expand/revise/stop.                                                        |
| Horizontal/vertical timelines, adoption milestones | Milestone journey shows dated events; phased plan/Gantt encodes interval lengths and workstream overlap.                                                                                  |
| Left/right/full evidence card                      | One evidence-panel family with orientation as a variation, not three ranked components.                                                                                                   |
| Three cards, three value drivers, three columns    | Value pillars explain mechanisms; outcome triptych displays measured outcomes; medallion encodes data contracts and refinement.                                                           |
| Four cards/quadrants                               | Four-part framework has no axes; use-case matrix requires explicit independent axes and a placement rule.                                                                                 |
| Cloud/industry reference diagrams                  | Reference architecture includes shared controls; quality-gate flow includes a failure/recovery route; lineage chain traces provenance; semantic model names data grain and relationships. |
| Cost/PoC results tables                            | Evidence table records measurements; capability comparison records evidence by option; ownership matrix defines responsibilities and access/output ownership.                             |
| Industry, event, and bold covers                   | One native cover; artwork masks/photography remain optional approved assets, not flattened clones.                                                                                        |

The catalog's aliases map all selected variants into the 30 retained families. This is a
purposeful abstraction of the source designs, not a pixel-identical bulk import of every deck.
