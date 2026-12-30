# Native authoring workflow

## Discover and confirm the target

Use the current tool schemas. A missing tool is a capability limitation, not permission to
invent its name, fields or implementation. Native contracts and typed writes are described
by `dbx-slides-api`; this workflow adds orchestration rather than a second action table.

For an existing presentation, use `deck_list` when its id is not known. After `deck_create`,
read the returned id and call `deck_get_info` with that explicit `targetDeck` if the discovered
schema supports it. Compare the returned id and title with the intended presentation before
writing. Do not stop at an empty created deck or require a browser selection to retarget MCP.

Creating a presentation does not change the session's bound deck. `targetDeck` routes one call
within the authenticated storage context; it does not mutate another call's target. It is separate
from identifiers in an action's own input. Carry it through reads, writes and final checks.
Skill files are server resources, not deck-specific calls, so do not add `targetDeck` to them.

If an older server lacks per-call targeting, use a supported explicitly bound connection.
If no such connection is available, report the limitation before writing. Never fall back to
an unrelated default deck. Deck resources can remain bound to the session default even when
tools support another target; prefer targeted tools for that other deck's evidence.

## Choose reusable native content

Discover compatible templates and individual components first. Choose by the information
relationship and required inputs, not a fixed deck length. Use the target's theme, grid,
font catalog and existing brand. Read the selected component's input card and native JSON
instead of loading an entire preview deck.

When brand work is requested and the host offers a saved-brand catalog, list compact summaries,
then read the selected package. Do not start generation on a suitable approved hit.
Use only the host's discovered generator and lifecycle when generation is necessary and authorized;
after an interruption, reconnect to the existing run rather than starting another.

A selected or generated brand has not necessarily changed the presentation. Confirm the actual
deck's supported theme, brand fields, assets and fonts after application. A research package
is not automatically a compatible native brand kit.

Set `/fonts/display` and `/fonts/text` with `deck_brand_set` to the brand's font names. Each takes
a `deck_fonts_list` id, a family name or the brand's whole CSS stack, such as
`'Whitney', 'DM Sans', sans-serif`. The first name is kept and named in exports even when the
catalog lacks it; slides draw it where it is installed, else the first catalog font in the stack,
else the theme's. Never replace a brand's font name with Inter.

When the brand's own typeface is not in `deck_fonts_list` and its files are available, also call
`deck_brand_set` for `/typefaces/display` and `/typefaces/text` with
`{family, faces: [{src, weight, style}]}`. Each `src` is a woff2, woff, ttf or otf data URL, or a
file reference the host returned. The kit stores the files with the deck and draws the typeface
instead of the `/fonts` face of that role. PowerPoint files name it without embedding it.

Theme structure and the optional dbx-tools
preset are owned by `dbx-slides-business-value`, not repeated here.

## Preserve and recover

Read the current slide and revision, edit in place, then use the normalized returned state.
Batch related mutations through the native action; do not replace a whole deck to revise text.
Preserve required fields, ids and unrelated metadata. Prefer a supported visibility or appearance
control over deleting a required field or setting it to `null`.

On validation failure, correct the input against the same unchanged revision. On a stale revision,
reread the current state and reconcile the intended edit. For uncertain writes after a timeout,
read the actual state before retrying; use HTTP idempotency only where the discovered contract
supports it. Do not blindly submit a second insert.

Restore, trash, delete, sharing and administration retain their own authorization boundaries.
Content-edit approval does not authorize them. Version restore is for a requested rollback,
never a workaround for targeting or stale-write errors. Await any authorized restore before
reading its result or validating.

## Deliver the requested result

After the last write, verify the same target and final revision with `dbx-slides-verify`.
Keep native validation, lint, inspected renders and user acceptance distinct. If an appearance,
render or export is unavailable, state exactly what was not checked.

dbx-tools embeds this fork's lightweight editor at a host-selected URL ending in
`/editor?deck=<id>`. It does not start the separate full Studio application or expose its
`window.turboslide.studio` browser adapter. Use native MCP/HTTP actions for agent work;
do not guess a loopback port, open an upstream site, or depend on browser component internals.
