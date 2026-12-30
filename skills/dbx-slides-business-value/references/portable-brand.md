# Apply a host portable brand to a native deck

A host may expose saved or researched portable brand packages. Use the host's standard brand
tools to list summaries, then read the selected package. Prefer an existing approved match over
starting another research run. A brand package is evidence and identity input; it is not a native
`BrandKit` and selecting it does not change the deck.

## Verify the source before styling

Use the package only when its organization, official site, sources, and artwork match the requested
brand. Treat generated fallback artwork, inferred colors, missing dark variants, and unverified font
URLs exactly as the package reports them. A logo alone does not verify a palette or type system.
Never call a deck organization-brand verified when the package or source evidence does not establish it.

If no approved package matches, keep the target's existing approved identity. For an operator-led
presentation, a verified host-approved editorial kit is preferable to an
invented organization palette. State the limitation instead of inferring colors from source HTML.

## Map only compatible fields

Read `brand.get`, `font.list`, and the current assets before writing. Apply one field at a time with
`brand.set` and the current revision. The portable light palette maps conservatively:

| Portable field      | Native field               | Rule                                                   |
| ------------------- | -------------------------- | ------------------------------------------------------ |
| `name`              | `/name`                    | Use the canonical brand name                           |
| `colors.foreground` | `/colors/light/text`       | Headings and body text                                 |
| `colors.background` | `/colors/light/background` | Slide ground                                           |
| `colors.muted`      | `/colors/light/caption`    | Captions and metadata                                  |
| `colors.border`     | `/colors/light/hint`       | Hints and quiet framing only when contrast is readable |
| `colors.primary`    | `/colors/light/primary`    | Links, key charts, and highlights                      |
| `colors.accent`     | `/colors/light/accent`     | Secondary charts and highlights                        |
| `voice.lexicon`     | `/lexicon`                 | Preserve evidenced names and spelling                  |

Do not derive the native dark palette by reversing or darkening light colors. Apply dark roles only
when the source package carries verified appearance-specific values compatible with the native roles;
otherwise retain the theme's dark appearance. `primaryHover`, application surfaces, density, and UI
control tokens have no native slide-kit equivalent and stay unapplied.

Write the brand's `typography.sans` stack to `/fonts/text` and its `display` stack (or `sans`) to
`/fonts/display`. A catalog family is used directly. Any other name is kept and named in exports,
drawn where it is installed and otherwise in the first catalog face of the stack or the theme's.
When the brand supplies the font files, also store them with `/typefaces/display` and
`/typefaces/text`. Without files, report that viewers lacking the font see the fallback. Import verified logo or icon bytes through native asset actions, preserve aspect
ratio and backing requirements, then reference the returned asset id from `/mark` or `/footer`. Never
redraw, recolor, strip a backing plate, or fabricate a dark asset.

## Confirm application

After the final brand write, reread `brand.get` and the deck revision. Render representative slides
in both appearances before authoring the full deck, then render every final slide. Check actual font
status, artwork, contrast, chart labels, and identity consistency. Keep brand research, native
application, rendered verification, and stakeholder approval as separate states.
