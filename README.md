# Turboslide

<picture>
  <source srcset="docs/readme/brand/lockup-light.png" media="(prefers-color-scheme: dark)" width="477">
  <img alt="The Turboslide mark, a slanted T with three bars under its left arm, beside the word Turboslide" src="docs/readme/brand/lockup-dark.png" width="477">
</picture>

Turboslide is a slides editor in the browser. People and agents edit the same presentation. Every menu command is an action, and agents run the same 202 actions over the command line, MCP and HTTP.

Use it at https://www.turboslide.com. You don't need an account.

## Features

- The editor has menus, a toolbar, keyboard shortcuts, a filmstrip, layouts, speaker notes and find and replace. Search the menus (Alt+/) finds any command by name. It saves as you type, and Version history brings back any earlier version.
- Slides hold text, pictures and logos, shapes and lines, tables, charts and animated patterns, which you can align, group and arrange.
- Nine themes each have a light and a dark appearance, and a brand kit sets your logo, colors, fonts and footer.
- A slideshow runs full screen, and Presenter view shows your notes, the next slide and a timer.
- Share by link or with people by name, with a role for each. Several people can edit at once, follow each other and leave comments.
- The assistant shortens a slide's text, writes its speaker notes or tailors the slide for a customer. Nothing changes until you accept its card.
- Downloads are PowerPoint, PDF, JPEG, PNG, a web page that presents itself and a Turboslide file that opens again. PowerPoint carries each slide as a picture or as editable text.

Tools > Advanced tools shows more commands in the menus. The [documentation](https://www.turboslide.com/docs) covers each feature.

## For agents

- Command line: in a checkout, `pnpm exec turboslide <command> --json` runs an action on a presentation folder. See [The command line](https://www.turboslide.com/docs/agents/cli).
- MCP: `pnpm exec turboslide mcp --deck <dir>` serves the actions as tools over standard input and output, and a running studio serves them at `/mcp`. See [MCP](https://www.turboslide.com/docs/agents/mcp).
- HTTP: `POST /api/actions/<id>?deck=<deck>` on a running studio runs one action. See [HTTP actions](https://www.turboslide.com/docs/agents/http).

### Agent skills

The public `skills/` tree follows the Agent Skills `SKILL.md` convention. It includes the native
Turboslide workflows and `dbx-slides-presentation-design`, the reusable guidance for clear layouts, type,
charts, diagrams, and visual review. The optional
[`dbx-slides-business-value`](skills/dbx-slides-business-value/SKILL.md) skill supplies
30 named editable components with descriptions, exact input pointers and individual native
JSON resources. It loads one component at a time, not a whole deck. See the
[skill catalog and independent installation](skills/README.md). The MCP server also exposes
`list_skills`, `get_skill` and `read_skill_file`, plus `skill://` resources and Skills extension
methods. See [Skills over MCP](docs/mcp-skills.md) for progressive loading and commit pins.
All names use `dbx-slides-`. Start with `dbx-slides-authoring` for explicit targets, template
and brand reuse, and ordered writes. The full Studio browser skill is not distributed; the
dbx-tools consumer uses the lightweight embedded editor and native MCP/HTTP actions.

List the available skills from this repository:

```sh
bunx skills add reggie-db/dbx-slides --list
```

Install one skill globally for Codex, or select another supported agent:

```sh
bunx skills add reggie-db/dbx-slides --skill dbx-slides-presentation-design --global --agent codex --yes
```

Install the Turboslide authoring and verification workflow together:

```sh
bunx skills add reggie-db/dbx-slides \
  --skill dbx-slides-create \
  --skill dbx-slides-verify \
  --global \
  --agent codex \
  --yes
```

### Release bundles

`bun run release:bundle` creates one prebuilt JavaScript application archive,
`dbx-slides-<version>-bun.tar.gz`, and its SHA-256 checksum. It builds the browser editor
JavaScript and CSS, transpiles the standalone viewer runtime once, and bundles the Bun server
and CLI with bundle-safe dependencies. Fonts, themes, shader resources, contracts and
the selected default deck are included. Skills are loaded from a commit-keyed cache, downloading
a missing snapshot on boot. The default pin is the release build commit; use `--skills-commit`
or `DBX_SLIDES_SKILLS_COMMIT` to select another full GitHub commit. No workspace packages, host-installed `node_modules`,
native addon binaries or standalone executable are shipped.

The builder checks out the annotated tag in a disposable worktree, installs its locked
development dependencies with `bun install --frozen-lockfile`, typechecks the server through
`bun run typecheck apps/server` and runs the focused native tests. Before accepting the archive, it extracts a second copy,
prepares the runtime dependencies and checks both entrypoints, HTTP routes and CLI HTML output.
The server smoke forbids runtime `Bun.build()` and `Bun.Transpiler` use.

```sh
bun run release:bundle -- --tag v0.1.0 --out release-out
```

An existing exact asset is verified and reused, including outside resume mode. An incomplete,
corrupt, revision-mismatched or runtime-incompatible asset fails with a recovery message rather
than being silently overwritten. Remove the invalid local pair to rebuild it from its tag.
Published tags and assets remain immutable.

Run the complete release:

```sh
bun run release
```

The command fetches origin's tags and `main`, commits non-ignored changes, updates `main`
and merges the current branch when Git can merge it cleanly. It increments the latest stable
semantic tag with a patch bump, creates an annotated tag, reuses a verified uploaded or local
asset or builds locally, pushes `main` and the tag, stages the draft asset, and dispatches one
publication workflow. The command returns after dispatch; check the GitHub Actions run for the
GitHub and npm publication results.
Release logs name each build, smoke-test, upload and dispatch stage, report its elapsed
time, and print a heartbeat every 15 seconds while an asynchronous stage is pending.
The package smoke explicitly identifies the cold commit-pinned GitHub skills fetch.
Application asset uploads start only after local validation; upload logs include file sizes.
Merge conflicts, unfinished merges and another worktree holding `main` stop the release
before tagging or publishing. Failed merges restore the original branch without resolving
conflicts or force-pushing.

If no stable semantic tag exists, the first release is `v0.1.0`. Legacy `-dbx.N` tags and
prerelease tags do not participate in version selection. Subsequent default releases are
`v0.1.1`, `v0.1.2` and so on. `--bump minor` or `--bump major` increments that component and
resets the lower components. `--tag <vX.Y.Z>` selects an exact new stable tag;
`--resume <tag>` resumes an existing draft, including a legacy draft.

```sh
bun run release --dry-run
bun run release
bun run release --bump minor
```

| Option                | Effect                                                                  |
| --------------------- | ----------------------------------------------------------------------- |
| `--no-local-build`    | Require an existing verified local or uploaded asset; never build in CI |
| `--no-commit`         | Require a clean working tree                                            |
| `--no-branch`         | Require `main`                                                          |
| `--no-push`           | Stop after the local tag and archive preparation                        |
| `--no-dispatch`       | Stop with the pushed draft and verified asset staged                    |
| `--no-wait`           | Accepted for compatibility; the command never waits after dispatch      |
| `--repo <owner/repo>` | Select the repository                                                   |
| `--out <directory>`   | Select the local archive directory                                      |
| `--dry-run`           | Inspect the next tag without changing source or release state           |

Only explicit dispatch starts the release workflow. It verifies the uploaded archive and
publishes it, with no workspace install, application rebuild, native runner or mandatory
second-platform archive. Missing assets fail with local-build instructions. Ordinary pushes,
PRs and tag pushes do not run Actions. Weekly upstream detection remains separate.

Release orchestration, application bundling, validation and runtime preparation require Bun,
not pnpm or its package cache. The runtime archive retains its registry-independent
`pnpm-lock.yaml`, which Bun reads directly. Development, Worker and contract-generation scripts
also use Bun. Use the fork-specific commands below for local server work.

To upload a manually prepared asset to an existing draft:

```sh
bun scripts/release-assets.ts --tag v2026.12.8-dbx.12 --dir release-out --upload
```

### Prepare a downloaded application

Release format 2 is an application archive, not a ready-to-run host dependency tree. After
verifying its checksum and revision, extract it and run:

```sh
cd dbx-slides
bun run setup
bun run start -- --port 0
# or bin/dbx-slides-server / bin/dbx-slides for the server or CLI
```

Preparation uses `bun install --production --frozen-lockfile` with the installer's configured
registry. The registry-independent `pnpm-lock.yaml` is consumed directly by Bun. The pinned
production roots are `sharp` (native image operations), `jsdom` (the server HTML sanitizer) and
`playwright-core` (browser-backed operations). Shader distribution files are prepackaged instead
of installing another dependency. Browser-backed operations detect installed Chromium first,
including an existing Playwright browser, then fall back to installed Google Chrome. Discovery
checks `PATH` and standard macOS, Linux and Windows installation locations. Set
`TURBOSLIDE_CHROME` to override discovery with a specific executable.

Browser installation is disabled by default. If no browser is installed, the operation fails
without downloading one. Set `TURBOSLIDE_INSTALL_BROWSER=true` to allow the installed Playwright
CLI to download Chromium only when needed. Programmatic callers can instead pass
`installBrowser: true` to `launchBrowser()`; `false` overrides the environment opt-in.
Playwright download-host and proxy configuration is inherited. Cold extraction of bundled
serverless Chromium also requires this opt-in. These settings select a binary for a separate
headless process, not an existing browser session. See [browser selection](docs/hosting-chromium.md#selection-order).

Optional Turboslide native effects are not included and use the existing TypeScript fallback.

Successful preparation validates Sharp's native image operation, the sanitizer DOM runtime and
the Playwright API before atomically writing `.runtime-ready.json`. Repeated preparation validates
and reuses an unchanged installation without another dependency install. An interrupted or failed
preparation has no readiness marker. The artifact's runtime manifest declares the required Bun
version and preparation paths. See [the installation contract](docs/release-installation.md) for
staging, locking, atomic cache publication and the manifest fields a parent installer consumes.

## Run the presentation server

Install with Bun, then view the included deck:

```sh
bun install
bun run server
```

### Develop and check the Bun application

The fork's server, embedded editor and release workflows do not require pnpm:

| Command                         | Scope                                                                   |
| ------------------------------- | ----------------------------------------------------------------------- |
| `bun install --frozen-lockfile` | Install from the committed `bun.lock` through the configured registry   |
| `bun run server`                | Run the direct Bun viewer and editor                                    |
| `bun run typecheck:server`      | Check the server and its referenced shared packages                     |
| `bun run test:server`           | Run all Bun server tests                                                |
| `bun run test:release`          | Check release orchestration, archive validation and runtime preparation |
| `bun run test:chrome`           | Run the snackbar and embedded editor shell tests through Vitest         |
| `bun run lint:server`           | Lint the server package against the existing lint policy                |
| `bun run build:server`          | Bundle the working tree into `.turboslide/application`                  |
| `bun run check:server`          | Run the scoped typecheck, tests, lint, formatting and application build |
| `bun run smoke:server`          | Run the browser smoke against disposable presentations                  |
| `bun run release`               | Build and publish the exact annotated release                           |

`check:server` runs its tasks sequentially and stops on failure. Its build uses the same
application builder as releases, without building the upstream Studio, Vercel functions,
Worker or native packages. TypeScript follows shared-package references for typechecking;
this is not a request to build or publish those packages. Vitest and TypeScript retain their
Node runtime, launched through Bun's scripts and local dependencies.

The local application build uses the root package version with a `-dev` suffix and records
`HEAD` as its revision. It includes uncommitted source changes, so use `release:bundle` for a
reproducible tagged archive. Prepare and run the local build with:

```sh
bun run build:server
bun .turboslide/application/prepare.mjs
.turboslide/application/bin/dbx-slides-server --port 0
```

The browser smoke needs an installed Chromium. Set `TURBOSLIDE_CHROME` to its executable
when it is not in the renderer's default locations. PostgreSQL integration tests skip when
their documented connection settings are absent; skipped tests are not live database validation.

The original `build`, `check` and `test` scripts still serve upstream's full workspace.
Its check runner, reusable check workflow, upstream-sync workflow and Vercel configuration
retain pnpm. Their package scripts, catalog and lockfiles are unchanged. They are outside
the fork-specific commands above and can recreate a local pnpm cache if explicitly run.
This fork's Bun commands do not need that cache. The configured registry must support the
npm audit endpoint for `bun audit --prod --audit-level=high` to report a result; an endpoint
failure is not a clean audit.

### Server options

Open `http://127.0.0.1:4321`. To view another presentation or choose a port:

```sh
bun run server --deck ./decks/my-deck --port 4321
```

`apps/server` owns the embedded Bun server, browser client and tests as the
`@dbx-tools/slides-server` workspace package. It depends on `@dbx-tools/slides` in
`packages/slides`, which owns the shared options, CLI and lazy lifecycle.
The existing `turboslide` CLI remains a separate headless command tool.

Embedding applications can use the [lightweight package](packages/slides/README.md):

```ts
import { start } from '@dbx-tools/slides';

const server = await start({ options: { port: 0, fileStorageDir: './.slides' } });
// Mount server.editorUrl and server.mcpUrl through the host's authenticated proxy.
await server.close();
```

The npm package downloads and prepares its pinned GitHub Release runtime on first use,
using an isolated cache. The embedded runtime includes Sharp, editor resources and
commit-pinned skills discovery. It does not require Chromium or include full Studio.

With no PostgreSQL connection configured, the server reads and writes local files.
The server CLI uses Fireargs directly and has no dependency on dbx-tools. Every configuration
option accepts either a flag or an environment variable:

| Flag                                      | Environment variable                               | Default           |
| ----------------------------------------- | -------------------------------------------------- | ----------------- |
| `--deck`                                  | `DBX_SLIDES_DECK`                                  | `decks/dbx-tools` |
| `--port`                                  | `DBX_SLIDES_PORT`                                  | `4321`            |
| `--base-path`                             | `DBX_SLIDES_BASE_PATH`                             | `/`               |
| `--disable-file-actions`                  | `DBX_SLIDES_DISABLE_FILE_ACTIONS`                  | `false`           |
| `--header-style`                          | `DBX_SLIDES_HEADER_STYLE`                          | Unset             |
| `--header-style-file`                     | `DBX_SLIDES_HEADER_STYLE_FILE`                     | Unset             |
| `--header-script`                         | `DBX_SLIDES_HEADER_SCRIPT`                         | Unset             |
| `--header-script-file`                    | `DBX_SLIDES_HEADER_SCRIPT_FILE`                    | Unset             |
| `--file-storage-dir`                      | `DBX_SLIDES_FILE_STORAGE_DIR`                      | Unset             |
| `--postgres-connection-uri`               | `DBX_SLIDES_POSTGRES_CONNECTION_URI`               | Unset             |
| `--postgres-connection-endpoint`          | `DBX_SLIDES_POSTGRES_CONNECTION_ENDPOINT`          | Unset             |
| `--postgres-connection-bearer-token`      | `DBX_SLIDES_POSTGRES_CONNECTION_BEARER_TOKEN`      | Unset             |
| `--postgres-connection-bearer-token-file` | `DBX_SLIDES_POSTGRES_CONNECTION_BEARER_TOKEN_FILE` | Unset             |

CLI values override environment values, then defaults apply. An explicit CLI connection source
also overrides its environment alternative, as does an explicit CLI token source.
Providing both connection sources or both token sources at the same precedence is an error.
Run `bun run server --help` for generated help, including the environment variable names.
The old `TURBOSLIDE_` connection environment names and `--postgres-url` flag are not accepted.

For same-origin iframe hosting, set `--base-path /api/slides/host` and forward that prefix
unchanged to the loopback server. Browser assets, API requests, fonts and navigation use the
configured prefix. The parent proxy is responsible for authenticating users and supplying a trusted
user identity; this option does not make the loopback server a public authenticated service.

To add CSS or JavaScript to the viewer and editor `<head>`, use inline content or local files:

```sh
bun run server \
  --header-style ':root { --host-accent: teal; }' \
  --header-style 'html { accent-color: var(--host-accent); }' \
  --header-style-file ./host.css ./overrides.css \
  --header-script 'document.documentElement.dataset.host = "embedded";' \
  --header-script-file ./host.js ./events.js
```

Each flag accepts one or more quoted values and can be repeated. Each value or UTF-8 file
becomes its own `<style>` or classic `<script>` tag. All styles precede all scripts; within
each type, inline values precede files, preserving the order within each flag.
Environment variables supply one value or path each; CLI values replace that flag's environment
value. Files are resolved relative to the server's working directory and read once before it
listens. A missing or unreadable file prevents startup; restart to load file changes.
Content runs in both pages, including when mounted under `--base-path`, and is not included in
downloaded presentations. Head scripts run before the body is parsed; use a `DOMContentLoaded`
listener when they need body elements.

These are trusted host configuration options, not a way to accept CSS, JavaScript or file paths
from request parameters. Supply CSS or JavaScript bodies without wrapping tags.
In-process callers can pass the same camel-case options as string arrays to `startServer()`.

Without PostgreSQL, `--file-storage-dir <directory>` enables persistent per-user storage through
the existing hosted-deck store. The supplied deck remains a read-only seed. Without this option,
local file behavior is unchanged.

Release archives include `decks/dbx-tools`, identified by `entrypoints.defaultDeck` in `release.json`.
An installer should resolve that path relative to the extracted archive and pass it through `--deck`.
Without `--deck`, the server opens the bundled seed regardless of the caller's working directory.

Archives also include the `blank`, `executive-brief`, `project-proposal` and `business-review`
templates under `decks/templates`. `bun scripts/build-templates.ts` regenerates the last three from
the business-value slide components. The `gt-brand` template is not packaged.

Over MCP, `deck_asset_add` takes image bytes as a data URL in `file` (PNG, JPEG, WebP or GIF, 25 MB
at most) or an allowlisted address in `url`. The server refuses file paths and SVG.

For an iframe whose parent owns presentation selection and naming, enable
`--disable-file-actions`. Editing and autosave continue through the native HTTP actions.
The UI omits new/open/copy/rename/trash controls, inbound image/file upload controls and file
shortcuts. Downloads and importing slides from an existing presentation remain available.
This is a UI policy, not an API authorization rule: the parent can still manage presentations
through HTTP. See [the editor host bridge](docs/editor-host-bridge.md) for save-state events and
parent-controlled navigation.

To keep presentations in PostgreSQL, pass a connection URI to the server. PostgreSQL becomes
the source of truth;
`.turboslide/viewer-postgres/` is only a local mirror used by the renderer.

```sh
export DBX_SLIDES_POSTGRES_CONNECTION_URI='<local PostgreSQL connection string>'
bun run server
```

For an AppKit app that serves a rotating Lakebase credential, use its connection endpoint instead
of a fixed PostgreSQL URL:

```sh
export DBX_SLIDES_POSTGRES_CONNECTION_ENDPOINT='http://127.0.0.1:8000/api/lakebase/connection'
export DBX_SLIDES_POSTGRES_CONNECTION_BEARER_TOKEN='<token generated by the parent app>'
bun run server
```

The parent app should pass its generated token through the child process environment or
`--postgres-connection-bearer-token <token>`. In-process callers can pass
`postgresConnectionEndpoint: { url, bearerToken }` to `startServer()` from
`@dbx-tools/slides-server/server`.
`--postgres-connection-bearer-token-file <path>` remains available as an alternative and rereads
the file for every endpoint request. Explicit CLI token options override the environment.
Passing both CLI token options is an error. Environment token sources are ignored without an endpoint.
Prefer the environment over CLI arguments when process-argument visibility matters.

The server requests the connection identity at startup and calls the same endpoint for a new
password every time Bun opens a physical PostgreSQL connection. It does not cache passwords.
Existing pool connections can continue to run queries until they close; a password rotation
applies to the next connection. If the endpoint changes host, port, database, user or TLS mode,
restart the server rather than silently connecting to a different database.

The request is `POST` with an empty JSON object and `Authorization: Bearer <broker-token>`,
including on loopback. This connection is between processes within the same Databricks App;
there is no separate platform OAuth token or dedicated Lakebase authorization header.
The endpoint must use HTTPS unless it addresses loopback over HTTP. Use exactly one of
`--postgres-connection-uri` and `--postgres-connection-endpoint`. The AppKit endpoint must be
enabled separately; this server option does not register it.

The adapter creates `dbx_slides.turboslide_blobs` when it connects. Select a different
dedicated application schema with `--postgres-schema` or `DBX_SLIDES_POSTGRES_SCHEMA`.
The schema is stable across local owner and deployed service-principal connections.
The host must grant those application identities access to that schema and its existing
and future tables before starting the server; request identities never select database roles.
There is no fallback to `public` on a permission error. When its owner first connects,
an existing `public.turboslide_blobs` is imported once, transactionally, without overwriting
destination rows. The source is retained; later starts do not restore deleted destination rows.

The `user` query parameter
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

export DBX_SLIDES_POSTGRES_CONNECTION_URI='<connection string using the password entered above>'
bun run server
```

For an existing Compose service, the server runs on the host and therefore uses the service's
published host port. `docker compose port <service> 5432` prints it. If the service does not
publish a port, add `127.0.0.1:5433:5432` under `ports`. A server running in another container on
the same Compose network uses the service name instead of `127.0.0.1` and the container's port
`5432`.

The server uses Bun, not Vite. `/` serves the standalone viewer directly, with the slide list, grid
and book views, theme switching and presentation mode. `/editor` serves the native canvas editor
directly. Its title, File menu, presentation picker, rename control, toolbar and filmstrip remain
inside the editor. Turboslide identity and sharing controls are omitted.

Loading, error and notification messages use compact floating plates in both appearances.
The opening indicator stays visible until the document loads; an opening failure offers Retry.
Long messages wrap on narrow screens, with error details scrollable inside the plate.
Inline form validation stays beside its field.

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

The server supports ZIP bundle upload and download. It does not expose the Studio's sharing,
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
| `apps/server`                                       | The Bun presentation server and its CLI: the standalone viewer and editor, with file or PostgreSQL storage.                                                                                           |
| `packages/schema`                                   | The document model: types and Zod schemas, the validator, the migrations, the layouts and the table of 202 actions.                                                                                   |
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
