# Branding and theme extension candidates

Current packaging clarification, 2026-12-09: the installable business-value skill uses
an optional dbx-tools identity preset and has no brand override by default. The observations
below came from the earlier research audit, not a branding dependency of the skill.
The shared-core source was rechecked at 0.11.52 for the handoff; the existing color,
font and asset ownership boundaries still apply. No dbx-tools changes were made here.

Snapshot: 2026-12-09. These are prioritized proposals, not implemented changes to dbx-tools.
Composition remains in dbx-slides. Recheck the [branding owner source](sources/branding-owner.md)
before implementing a proposal; do not create a parallel local brand schema.

## Already owned

`@dbx-tools/shared-core` 0.11.51 exports `BrandContextSchema`, `parseBrandContext`, and its color,
asset, typography, chart, density, and font contracts. `@dbx-tools/ui` supplies the brand provider,
CSS variables, logo selection, and `applyBrandContext`. The existing context already supports:

- Light logo/icon, optional dark variants, and on-primary placement.
- Baseline, expected, and range chart colors.
- Sans, mono, and display stacks plus title, body, and caption metrics.
- An optional primary remote/embedded web font.
- Provenance sources and visual references.

Turboslide's existing native `BrandKit` independently owns six roles per appearance, two catalog
fonts, logo assets, footer, frame, counter, and placement. These fixtures configure that owner;
they do not translate shared-core into a second presentation schema.

## Prioritized list

| Priority | Observed need                                                                                                                                 | Owning extension                                                                                                                                                                     | Acceptance criteria                                                                                                                                                                                                                                              |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1       | Official slides pair Navy/Oat, ink bands, muted cards, and labels on filled charts. One neutral set cannot specify both appearances safely.   | Extend shared-core's brand colors with appearance-aware surface/foreground/separator pairs, then teach the existing UI bridge to apply them. Keep old contexts valid.                | Both appearances expose complete readable pairs; contrast checks cover normal text, muted text, labels on fill, and focused controls. The AppKit bridge no longer needs to deliberately skip dark neutral remapping for a context that supplies safe dark pairs. |
| P1       | Genuine corporate/product marks have placement-specific variants. Discovery may currently choose an `og:image` and return only a light asset. | Improve existing generator discovery, validation, and provenance. Do not add another dark-logo field: it exists.                                                                     | Capture source URL/hash, verified usage/background, and allowed variants. Distinguish logo from social artwork; preserve missing-variant state instead of recoloring. Test selection on light, dark, and primary surfaces.                                       |
| P2       | Scorecards, grouped comparisons, and multiple architecture categories need distinct, legible chart roles.                                     | Extend the existing chart palette beyond baseline/expected/range with categorical, diverging, and status roles plus appearance-aware label-on-fill pairing.                          | Each category remains distinct in both appearances; text labels and non-color encodings preserve meaning. Mappings do not assign success/failure semantics merely from brand hue. Existing three chart roles remain supported.                                   |
| P2       | Supplied guidance names DM Sans 400/500/700 and DM Mono 400/500. A singular webFont does not describe a complete face set.                    | Extend the existing font contract with multi-face family, weight, style, source/hash, license, and embedding policy. Extend native font catalog separately when adopting a new face. | Font bytes resolve offline, declared weights really load, license/embedding policy is explicit, and render/export fallback is reported. Do not weaken the current default-off embedding policy.                                                                  |
| P3       | Sellers reuse decision layouts, grids, connectors, and evidence slots.                                                                        | Keep templates/compositions and their selection guidance in native dbx-slides.                                                                                                       | A native component imports through normal actions, retains editability, and passes source/slot/theme tests. No geometry, action lifecycle, or template registry is added to shared branding.                                                                     |

## Presentation-specific observations

- Corporate Navy900 and older Field Navy800 must be named alternatives, not silently merged.
  The current presets record both, with Corporate as the default.
- The authored dark preset is not proof of an official dark corporate deck standard. It pairs
  native text/surface roles for reuse and is tested separately.
- Logo availability is distinct from logo permission. The committed library includes neither
  source customer artwork nor copied product marks.
- A theme includes type metrics and frame behavior, not just colors. Fixed freeform geometry
  still needs remeasurement after content or font changes.
- A cost bridge is an authoring composition until the native chart owner adds a waterfall kind.
  Any future waterfall contract belongs in the native schema/render/action parity chain.
- Product UI controls and dashboard layouts in the DuBois archive are not presentation patterns
  simply because they share the brand. They are excluded from the component count.

## Ownership evidence

- Shared schema: sibling `dbx-tools/packages/js/shared/core/src/brand-utils.ts`, public exports
  through `src/index.ts`, and package export map. See [source note](sources/branding-owner.md).
- UI application: sibling `packages/js/ui/appkit/src/branding/brand-bridge.css`, especially its
  deliberate dark neutral exclusions, and public branding subpaths.
- Asset discovery: sibling `packages/js/node/appkit-generator/src/assets.ts`, current light-only
  discovery result; configuration and font embedding under `src/config.ts` and `src/generate.ts`.
- Native presentation record: `packages/schema/src/brand.ts`; themes in the same owner; actual
  font IDs in `packages/schema/src/fonts.ts`; overrides in `packages/render/src/theme-css.ts`.

No sibling repository changes were made. Implement these as changes to those owners with their
own compatibility tests and release process when scheduled.
