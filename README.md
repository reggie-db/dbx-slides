# Turboslide

<picture>
  <source srcset="docs/readme/brand/lockup-light.png" media="(prefers-color-scheme: dark)" width="477">
  <img alt="The Turboslide mark, a slanted T with three bars under its left arm, beside the word Turboslide" src="docs/readme/brand/lockup-dark.png" width="477">
</picture>

Turboslide is a slides editor in the browser. People and agents edit the same presentation: agents run the same 203 actions over the command line, MCP and HTTP.

Use it at https://www.turboslide.com. No account is needed.

## Features

- The editor has menus, a toolbar, keyboard shortcuts and Search the menus (Alt+/), with a filmstrip, layouts, speaker notes and find and replace. It saves as you type, and Version history brings back any earlier version.
- Slides hold text, pictures and logos, shapes and lines, tables, charts and animated patterns, which you can align, group and arrange.
- Nine themes each have a light and a dark appearance, and a brand kit sets your logo, colors, fonts and footer.
- A slideshow runs full screen, and Presenter view shows your notes, the next slide and a timer.
- You share by link or with people by name, with a role for each. Several people can edit at once, follow each other and leave comments.
- The assistant shortens a slide's text, writes its speaker notes or tailors the slide for a customer. Nothing changes until you accept its card.
- Downloads are PowerPoint (each slide as a picture, or editable text), PDF, JPEG, PNG, a web page that presents itself, and a Turboslide file that opens again.

Tools > Advanced tools shows more commands in the menus. The [documentation](https://www.turboslide.com/docs) covers each feature.

## For agents

- Command line: in a checkout, `pnpm exec turboslide <command> --json` runs an action on a presentation folder. See [The command line](https://www.turboslide.com/docs/agents/cli).
- MCP: `pnpm exec turboslide mcp --deck <dir>` serves the actions as tools over standard input and output, and a running studio serves them at `/mcp`. See [MCP](https://www.turboslide.com/docs/agents/mcp).
- HTTP: `POST /api/actions/<id>?deck=<deck>` on a running studio runs one action. See [HTTP actions](https://www.turboslide.com/docs/agents/http).

### Agent skills

The public `skills/` tree follows the Agent Skills `SKILL.md` convention. It includes the native
Turboslide workflows and `presentation-design`, the reusable guidance for clear layouts, type,
charts, diagrams, and visual review. The reusable guidance contains no Databricks customer or
private Databricks material.

List the available skills from this repository:

```sh
bunx skills add reggie-db/dbx-slides --list
```

Install one skill globally for Codex, or select another supported agent:

```sh
bunx skills add reggie-db/dbx-slides --skill presentation-design --global --agent codex --yes
```

Install the Turboslide authoring and verification workflow together:

```sh
bunx skills add reggie-db/dbx-slides \
  --skill turboslide-create \
  --skill turboslide-verify \
  --global \
  --agent codex \
  --yes
```

### Release bundles

`bun run release:bundle` is the single archive builder used locally and by GitHub Actions. It
checks out the tagged revision into a disposable worktree, installs there, builds the CLI, deploys
its production dependencies, copies the public skills, contracts, theme, and fonts, writes
`release.json`, creates a SHA-256 checksum, and runs the bundled executable once. It does not
change the current checkout or run the test suite, so consecutive builds need no cleanup.

Build the archive for the current computer from an annotated tag:

```sh
bun run release:bundle -- --tag v2026.12.8-dbx.1 --out release-out
```

Pushing an annotated `v*` semantic-version tag starts the release workflow. The tag must point to
a commit already on `main`, and that commit's `check` workflow must have passed. The release job
builds Linux and macOS archives without repeating the test suite.

## Run the viewer

Install with Bun, then view the included deck:

```sh
bun install
bun run viewer
```

Open `http://127.0.0.1:4321`. To view another presentation or choose a port:

```sh
bun run viewer --deck ./decks/my-deck --port 4321
```

To keep the viewer's presentations in PostgreSQL, put the connection string in an environment
variable and pass it to the viewer. PostgreSQL becomes the source of truth;
`.turboslide/viewer-postgres/` is only a local mirror used by the renderer.

```sh
export TURBOSLIDE_POSTGRES_URL='<local PostgreSQL connection string>'
bun run viewer --postgres-url "$TURBOSLIDE_POSTGRES_URL"
```

The adapter creates the `turboslide_blobs` table when it connects. The `user` query parameter
selects a storage namespace. The first request for a user seeds that namespace with the selected
deck and its sibling decks. The same deck id can therefore exist independently for two users:

```text
http://127.0.0.1:4321/?user=reggie.pierce
http://127.0.0.1:4321/editor?user=another.user
```

Stored paths are prefixed with the request identity, for example
`users/local%3Areggie.pierce/decks/gt-brand/deck.json`. The editor sends the same identity as
`x-turboslide-user` on document and action requests to simulate an upstream request header. Asset
URLs carry the same development identity in their path, so two open users do not share identity
through a process-wide browser cookie.

The query parameter and header are development identity inputs, not authentication. Keep this task
on loopback. If a trusted local proxy supplies `x-turboslide-user`, it must remove any
client-supplied value and replace it with the authenticated principal. The storage adapter encodes
that principal as one path segment before every Blob operation, so one namespace cannot overlap
another.

For a disposable Docker service:

```sh
read -rsp 'PostgreSQL password: ' POSTGRES_PASSWORD
echo
export POSTGRES_PASSWORD

docker run --name turboslide-postgres \
  -e POSTGRES_USER=turboslide \
  -e POSTGRES_PASSWORD \
  -e POSTGRES_DB=turboslide \
  -p 127.0.0.1:5433:5432 \
  -d postgres:18

export TURBOSLIDE_POSTGRES_URL='<connection string using the password entered above>'
bun run viewer --postgres-url "$TURBOSLIDE_POSTGRES_URL"
```

For an existing Compose service, the viewer runs on the host and therefore uses the service's
published host port. `docker compose port <service> 5432` prints it. If the service does not
publish a port, add `127.0.0.1:5433:5432` under `ports`. A viewer running in another container on
the same Compose network uses the service name instead of `127.0.0.1` and the container's port
`5432`.

The task uses Bun, not Vite. `/` serves the standalone viewer directly, with the slide list, grid
and book views, theme switching and presentation mode. `/editor` serves the native canvas editor
directly. Its title, File menu, presentation picker, rename control, toolbar and filmstrip remain
inside the editor. Turboslide identity and sharing controls are omitted.

Both pages can be used as an iframe `src`. They do not exchange presentation selection, identity,
or navigation messages with the parent page. The consuming application owns the iframe URL:

```html
<iframe
  src="http://127.0.0.1:4321/?user=reggie.pierce&deck=gt-brand"
  allow="fullscreen; clipboard-read; clipboard-write"
></iframe>
```

Edits write through the same validated action dispatcher and store as the CLI. `--deck` chooses
the seed presentation for a new PostgreSQL user namespace. The server binds to loopback only;
Ctrl+C stops it. This loopback-only identity is not hosted authentication.

The viewer task supports ZIP bundle upload and download. It does not expose the Studio's sharing,
PPTX export worker or MCP surface. It does not require Chromium or a separate build step. The
inherited `dev` task targets the upstream Studio app, which is not included in this checkout.

## Embed the editor

`ViewerShell` defaults to the complete editor chrome for applications that supply the native
editor state and stage:

```tsx
<ViewerShell {...shell} editor={editor} editorChrome="full">
  <Editor {...stage} />
</ViewerShell>
```

Use `editorChrome="embedded"` for the full editing surface with one unbranded application row. It
removes product identity, Assist, comments, account and sharing controls while leaving the editing
menus, the general toolbar, the filmstrip and the slideshow available.

Set `editorChrome="formatting"` when an application only wants native slide editing, contextual
formatting controls, their pickers, Format options, and snackbar feedback. That composition omits
the title and brand row, menu bar, general toolbar controls, filmstrip, notes, source drawer, and
non-formatting tail controls from the DOM. Neither composition replaces the host's action
authorization: the host still owns the `EditorShellInput`, current revision, selection, editor
handle, and `dispatch` implementation.

## Host it yourself

### On your own server

```sh
NITRO_PRESET=node-server pnpm --filter @turboslide/studio build:deploy
PORT=3000 node apps/studio/.output/server/index.mjs
```

Started from the checkout, the server keeps presentations in `decks/`, like `pnpm dev`. Behind a proxy, set `TURBOSLIDE_TRUST_PROXY=1` so the studio reads the forwarded host.

### On Vercel

The project needs a Pro plan, because exports run for up to 800 seconds and a cron job runs every ten minutes.

1. Import the repository with `apps/studio` as the root directory. `apps/studio/vercel.json` sets the build.
2. Create a public Blob store and connect it to the project, which sets `BLOB_READ_WRITE_TOKEN`. Without it, edits last only until the instance restarts.
3. Set the variables below and deploy.

| Variable                     | What it sets                                                    |
| ---------------------------- | --------------------------------------------------------------- |
| `TURBOSLIDE_SESSION_SECRET`  | The key of the browser's identity cookie, 32 characters or more |
| `TURBOSLIDE_DOWNLOAD_SECRET` | The key that signs download links, 16 characters or more        |
| `TURBOSLIDE_TOKEN`           | The first bearer token, for the admin. Agents use API keys      |
| `TURBOSLIDE_PUBLIC_ORIGIN`   | Your site's address, for the page head and the sign in emails   |
| `BLOB_READ_WRITE_TOKEN`      | The public Blob store, set when you connect it                  |

`openssl rand -hex 32` prints a secret. These are optional:

| Variable                                                                   | What it adds                                                                       |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `TURBOSLIDE_BLOB_PRIVATE_TOKEN`                                            | A private Blob store for the documents. Pictures stay on the public store          |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                                 | Sign in with Google, which also needs an accounts database (`TURBOSLIDE_ACCOUNTS`) |
| `TURBOSLIDE_ROOM_HOST`, `TURBOSLIDE_ROOM_SECRET`, `TURBOSLIDE_ROOM_BEARER` | Live editing through the realtime Worker on Cloudflare (`apps/realtime-worker`)    |

[Run Turboslide yourself](https://www.turboslide.com/docs/self-hosting) lists every variable, and [docs/hosting.md](docs/hosting.md) is the full reference.

## How it is built

Turboslide is a pnpm workspace of TypeScript packages on Node 24, with one Rust crate. A presentation is a typed document: a `deck.json` with one JSON file per slide. Every change, from the editor, the command line, MCP or HTTP, is one action from the table in `packages/schema`. One dispatcher checks its input and applies it, so every surface edits the same way.

| Part                                                | What it does                                                                                                                                                                                          |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/studio`                                       | The web app: TanStack Start with React 19 on Vite and Nitro. It serves the editor, the viewer, the slideshow, the docs, and the HTTP and MCP routes for agents.                                       |
| `packages/schema`                                   | The document model: types and Zod schemas, the validator, the migrations, the layouts and the table of 203 actions.                                                                                   |
| `packages/render`                                   | One renderer that turns a slide into HTML and CSS for the editor, the viewer, the slideshow, the screenshots and the exports.                                                                         |
| `packages/viewer`, `packages/chrome`                | The React stage, with selection, handles and snapping, and the editor around it: menus, toolbar, filmstrip and dialogs. The styles are plain CSS on design tokens.                                    |
| `packages/store`                                    | The deck store with versions and slide leases. It writes files under `decks/` in a checkout and to Vercel Blob when hosted.                                                                           |
| `packages/export`, `packages/headless`              | Renders and downloads in headless Chromium through `playwright-core`. PowerPoint files are written with pptxgenjs.                                                                                    |
| `packages/agent`, `packages/mcp`, `apps/cli`        | The dispatcher, the HTTP request rules, the MCP server and the `turboslide` command. The contracts (OpenAPI, `llms.txt`, the MCP tools and the skill references) are generated from the action table. |
| `packages/realtime`, `apps/realtime-worker`         | Live editing and presence through a Cloudflare Worker with Durable Objects. On the hosted studio, its D1 database keeps the accounts, which use better-auth.                                          |
| `packages/effects`, `crates/turboslide-native`      | Dithering and image comparison in Rust, built as a Node addon and as WebAssembly, with a TypeScript copy of the same arithmetic.                                                                      |
| `packages/lint`, `packages/theme`, `packages/fonts` | The slide checks, the nine themes and the catalog of openly licensed fonts.                                                                                                                           |

Vitest runs the unit tests and Playwright runs the browser tests. `pnpm check` runs the whole acceptance chain.

```sh
pnpm generate-routes
pnpm typecheck
pnpm test
```

[AGENTS.md](AGENTS.md) has the rules for working in the repository, and [docs/README.md](docs/README.md) indexes the documents.

## License

MIT ([LICENSE](LICENSE)). Third-party licenses are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
