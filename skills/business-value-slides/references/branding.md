# Optional dbx-tools brand preset

Use [assets/brands/dbx-tools.json](../assets/brands/dbx-tools.json) only when a dbx-tools
presentation identity is requested. Individual slide resources otherwise inherit the target
deck's theme and brand.

The preset uses the dbx-tools navy and green identity colors, a white light ground and a
separately authored dark palette. Its muted tones and dark colors are presentation adaptations.
It is not a corporate brand standard and contains no corporate/product marks.

The file is a native `BrandKit` record, not CSS. Apply approved fields with the connected
server's `brand.set` action and discovered pointers. Do not invent a whole-kit upload action.
See [theme structure](themes.md) for the supported record shape and inheritance.

The semantic `blue` role resolves to the kit's primary accent. It is not a literal blue.
Do not use the identity green as an automatic success signal. Check contrast, chart labels
and actual loaded fonts in light and dark.

The preset selects DM Sans through native catalog IDs. It embeds no font files or artwork.
Confirm availability with the target's current `font.list`. A CSS family name does not prove
font bytes were loaded or included in an export. Import approved artwork with native asset
actions only when requested, preserving its aspect ratio and permitted background.
