# Theme structure and styling

Use this guide when choosing the presentation's visual system. A theme, a brand override
and a component have different responsibilities.

| Layer     | Owns                                                                                                                   | Native operation                                                                               |
| --------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Theme     | Base light/dark colors, typefaces, heading treatment, title composition, background shapes, frame and counter behavior | Discover `theme.list`; select the returned ID with `deck.set` at `/theme`                      |
| Brand kit | Approved identity overrides: colors, catalog fonts, marks, footer, frame switches and placement                        | Read `brand.get`; edit individual fields with `brand.set`; remove overrides with `brand.reset` |
| Component | Message, chart/table structure, reading order, block boxes, connectors and data-dependent geometry                     | Insert with `slide.insert`; edit through the discovered block/chart actions                    |

A `BrandKit` JSON file is an override record, not a complete custom-theme file. The native
theme library owns decorative background shapes and title compositions. Do not put arbitrary
CSS, custom theme IDs, card radii or layout coordinates in a brand record.

## Brand record shape

Every field is optional. Discover the target's current contract before applying one.

- `name`, `appearance`: identity name and initial `light` or `dark` appearance.
- `colors.light`, `colors.dark`: `text`, `background`, `caption`, `hint`, `primary`, `accent`.
- `fonts`: `display` and `text`, each a native catalog font ID. `brand.set` also takes a family name
  or CSS stack and keeps a name outside the catalog under `typefaces`.
- `typefaces`: `display` and `text`, each a family outside the catalog, with its font files when known. It is
  drawn instead of the `fonts` face of that role.
- `mark`, `footer`: native logo kind, registered asset reference and permitted slot settings.
- `counter`: visibility, supported format and title-slide behavior.
- `frame`: `rails`, `rules`, `crosses` switches.
- `positions`: native corner/hidden positions for the mark and footer logo.
- `lexicon`: spellings to preserve.

Unspecified values inherit the native theme or the host's default kit. Read the actual target
before claiming that a missing deck-level brand record means no branding. Changing `/theme`
does not clear a kit.

## Color, typography and shape rules

- Use `paper` with `ink` for the main ground, `plate` for a quiet group surface, `ink-2` for
  secondary labels and `hair` for separators. Pair an `ink` band with `paper` text.
- `blue` is the primary identity role and `accent` is the secondary role. A primary hue is
  not inherently a success, warning or failure signal. Keep status meaning distinct.
- Specify readable foreground/surface pairs in each appearance. Do not invert a light
  palette mechanically, recolor a logo or assume a light asset works on a dark fill.
- Keep one display hierarchy and consistent body/metadata sizes. Confirm real font files
  and weights load. A family name alone does not embed font bytes.
- Reuse the selected component's margins, spacing, card corners and connector treatment.
  A rounded card is a native block choice, not a property of the brand kit. Avoid mixing
  unrelated card, line and arrow styles in one presentation.
- Theme background parts sit behind content and can occupy title or edge regions.
  Inspect them with the actual component before choosing a theme. A new palette does not
  move a text box or a connector.
- Freeform resources use a fixed 1600 by 900 sheet. Edit copy to fit its measure and
  recompute geometry after changing content, fonts or time/value scales. Theme switching
  does not provide automatic reflow.

## Acceptance

Render every authored slide in light and dark using the actual target kit and loaded fonts.
Inspect content clearance from background shapes, contrast, line weights, chart labels,
logo backgrounds and text overflow. Preserve native editability. Verify any requested export
separately. If the host lacks a requested theme capability, report that limit instead of
inventing fields or flattening the result.
