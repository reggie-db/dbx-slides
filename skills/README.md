# Public skills

Each skill is a directory with a `SKILL.md` entrypoint. Install only the skills needed by
the authoring host. The native product skills document execution; optional content skills
add resources without adding component-specific execution tools.

| Skill                                                                     | Purpose                                                                |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [dbx-slides-create](dbx-slides-create/SKILL.md)                           | Native document structure and typed writes                             |
| [dbx-slides-api](dbx-slides-api/SKILL.md)                                 | Discover and call native CLI, MCP and HTTP actions                     |
| [dbx-slides-authoring](dbx-slides-authoring/SKILL.md)                     | Select targets, reuse templates and brands, and sequence native writes |
| [dbx-slides-whole-deck](dbx-slides-whole-deck/SKILL.md)                   | Plan and write every slide of a new deck in one pass                   |
| [dbx-slides-bulk-edit](dbx-slides-bulk-edit/SKILL.md)                     | Add sections, combine decks and revise many slides                     |
| [dbx-slides-verify](dbx-slides-verify/SKILL.md)                           | Validate, render, lint and inspect exports                             |
| [dbx-slides-presentation-design](dbx-slides-presentation-design/SKILL.md) | General editable slide composition                                     |
| [dbx-slides-business-value](dbx-slides-business-value/SKILL.md)           | Objectives, outcomes and business-value components with input cards    |

All public skill names, folder names and MCP skill URIs use the `dbx-slides-` prefix.
Start with `dbx-slides-authoring` for a multi-step deck task, then load only the specialized
skills and resources needed.

The full Studio browser-automation skill is not distributed by this fork. dbx-tools embeds
the lightweight editor at `/editor?deck=<id>`; it does not launch `apps/studio` or expose that
application's `window.turboslide.studio` adapter. The editor itself is unchanged. Agent authoring
uses the native MCP/HTTP surface without requiring an open page.

## Install content independently

The public source is `reggie-db/dbx-slides`, path `skills/dbx-slides-business-value`.
Use the host's existing skill installer with that repository/path and an explicitly reviewed
commit SHA. Install the whole directory so relative resource paths resolve. No Bun install,
application release or running server change is needed to use these JSON and Markdown files.
The MCP server can also serve these files directly without a host-side installation.
See [Skills over MCP](../docs/mcp-skills.md) for discovery, pinned boot loading and cache options.
It never overwrites the host's installed skills.

Without an installer, make a pinned sparse checkout:

```sh
git clone --filter=blob:none --no-checkout https://github.com/reggie-db/dbx-slides.git slide-resources
git -C slide-resources sparse-checkout set skills/dbx-slides-business-value
git -C slide-resources checkout --detach <reviewed-commit-sha>
```

Copy `slide-resources/skills/dbx-slides-business-value` into the host's skill directory only
when that destination does not exist. To update, review the pinned snapshot's diff and use
the host's existing update procedure. Keep the application version and content commit distinct.

## Resource loading

Start with a skill's `SKILL.md`. For components, read `references/catalog.json`, then only the
chosen `card` and `slide` paths, relative to that skill's root. Cards describe content inputs,
not callable tools or whole-slide replacement requirements. The connected server's action
discovery owns callable names and schemas.
For an ordered presentation, the optional `references/recipes/index.json` selects one compact
narrative recipe by objective. A recipe references component IDs without loading every slide.

The composition source and generator live under `examples/databricks-sales-components/`.
The complete example deck is for preview and testing, not mandatory model context.
