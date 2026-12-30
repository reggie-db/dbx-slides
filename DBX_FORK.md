# dbx-slides fork

This repository is the public dbx-slides fork of Turboslide. Upstream remains the owner of the
presentation model, editor, renderer, exporters, CLI, and MCP implementation.

## Fork customizations

The fork keeps one narrow integration seam in the native export package:

- PDF export accepts caller-provided theme, font, and asset resolvers.
- Scene extraction accepts the same caller-provided resources.
- Native defaults remain unchanged when callers do not provide those options.

The customization lets an embedding application supply its own licensed brand resources without
copying or replacing Turboslide's renderer or export algorithms.

The server the embedding application runs also adjusts the upstream viewer and editor:

- Slides keep the deck's own light or dark. The `dbx-slides:theme` message from the same origin
  changes only the chrome around them, and the editor hides its appearance menu. The message can
  also carry the host's fonts, corner radius and colors.
- A host can draw the viewer's and editor's notifications itself
  ([Editor host bridge](docs/editor-host-bridge.md)).
- The served viewer leaves out the theme and keyboard shortcut buttons, fits one toolbar row on a
  phone, and offers PowerPoint and PDF export through `export.run`.
- The `dbx-slides:present` message hides the viewer chrome while the host fills the screen.

The standalone deck file keeps upstream behavior.

The fork also maintains the repository's public Agent Skills. Reusable presentation guidance lives
under `skills/`. The `dbx-slides-presentation-design` skill is the canonical public layout and visual-review
skill and excludes Databricks customer material and private Databricks instructions.

All skill folders and public names use the `dbx-slides-` prefix. `dbx-slides-authoring` owns
the reusable target-selection, template reuse and revision-ordering workflow. Host-specific
tool aliases, generator tools and process management remain with the embedding host.
The upstream Studio browser-automation skill is removed because the managed dbx-tools consumer
launches the lightweight Bun editor, which has no `window.turboslide.studio` adapter.
The editor application and upstream full Studio source remain intact.

The fork's `check` workflow runs the full TypeScript build, the public skill tests, the export
tests, and the CLI build. It records upstream dependency-audit failures without failing the fork,
and does not run inherited tests that launch Chromium on a runner where no browser is installed.

## Upstream updates

`.github/workflows/upstream-sync.yml` checks upstream once each Monday. When upstream moves, it
updates the single `automation/upstream-sync` branch and opens or updates a pull request into
`main`. The workflow tests the merge locally and records whether the customization still
typechecks, its focused tests pass, and the CLI builds. Conflicts remain visible in the pull
request for manual resolution. The workflow never merges the pull request or writes directly to
`main`.

All other work uses a topic branch and a pull request into `main`. The `check` workflow runs on
pull requests, merge-queue commits, and pushes to `main`.

## Releases

After the `check` workflow succeeds, create an annotated, v-prefixed semantic version tag on that
reviewed commit in `main`, such as `v2026.12.8-dbx.1`, then push the tag to run
`.github/workflows/release.yml`. Ordinary branch pushes never publish releases. A manual workflow
run can resume an existing draft tag, but a published release is immutable and requires a new
version.

The workflow creates a draft release, builds every supported platform, uploads a platform-specific
archive and SHA-256 checksum, and publishes the release only after every build succeeds.

Each archive contains:

- `bin/dbx-slides`, the stable executable entry for lazy installers.
- The production CLI deployment under `apps/cli`.
- The native theme and font resources used by bundled rendering and export.
- A repository/build-commit pin for public Agent Skills, fetched into a verified cache on first boot.
- The generated agent manifest, MCP tool catalog, OpenAPI document and agent guides under
  `contracts/`.
- `release.json`, the versioned installer manifest. It records the fork revision, upstream
  repository, platform, architecture, entrypoints, contract paths and MCP schema behavior.

The archive is suitable for a multi-file installer such as `@dbx-tools/core` `bin.ensure()`. Point
the installer at `bin/dbx-slides` after extraction, read `release.json` instead of hard-coding the
other paths, and verify the archive with the adjacent checksum asset. The launcher requires Bun
because Turboslide's distribution keeps workspace TypeScript modules as runtime dependencies. MCP
runtime tool schemas retain their draft-07 marker, and repeated input definitions use lossless
`$ref` deduplication so a client can hydrate selected tools without normalizing or weakening the
schema.
