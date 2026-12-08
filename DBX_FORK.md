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

## Upstream updates

`.github/workflows/upstream-sync.yml` checks upstream every day. When upstream moves, it creates a
pull request from the upstream commit into this fork. The workflow tests the merge locally and
records whether the customization still typechecks, its focused tests pass, and the CLI builds.
Conflicts remain visible in the pull request for manual resolution.

## Releases

Push a semantic version tag beginning with `v`, such as `v2026.1008.3-dbx.1`, to run
`.github/workflows/release.yml`. Each supported runner publishes a platform-specific archive and a
SHA-256 checksum to the GitHub release.

Each archive contains:

- `bin/dbx-slides`, the stable executable entry for lazy installers.
- The production CLI deployment under `apps/cli`.
- The native theme and font resources used by bundled rendering and export.
- `release.json`, which records the fork revision, upstream revision, version, platform, and
  architecture.

The archive is suitable for a multi-file installer such as `@dbx-tools/core` `bin.ensure()`. Point
the installer at `bin/dbx-slides` after extraction and verify it with the adjacent checksum asset.
The launcher requires Bun because Turboslide's distribution keeps workspace TypeScript modules as
runtime dependencies.
