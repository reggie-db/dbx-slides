---
status: blocked
created: 2026-12-09
specs:
  - ../../packages/slides/README.md
  - ../release-installation.md
---

# Self-contained slides package

## Outcome

Implementation and GitHub publication are verified at `v2026.12.8-dbx.20`, built from
`6eef06613e07f6db0746036da0fd1d7730044373`. The GitHub-only workflow and an independent
public-download consumer smoke passed. npm bootstrap and trusted-publisher setup remain
blocked on maintainer account access. No npm key was collected or stored.

## Scope

Publish `@dbx-tools/slides` to npm with canonical startup options, CLI, `init()` and
`start({ options? })`. The package lazily provisions the exact GitHub Release
`@dbx-tools/slides-server` artifact. The returned server handle owns process cleanup,
MCP readiness, endpoint discovery and skills access. No dbx-tools dependency or host
installer is required. Do not edit the sibling consumer in this change.

## Install and API

- Importing options or the package performs no installation.
- `init` uses loqkit predicate-before/after locking on a version, revision,
  digest, platform, architecture and Bun-specific cache location.
  Its default root is `~/.dbx-tools/slides/<identity-hash>`, overridable through
  `cacheDir` or `DBX_SLIDES_CACHE_DIR`; host dependencies are never modified.
- Verify SHA-256 from the npm-bundled descriptor, reject links and traversal,
  validate the manifest, prepare frozen dependencies and atomically rename staging.
- `start` sends secrets and configuration by IPC, waits for native MCP readiness,
  and returns URLs, `mcpPath`, `skills()`, `readSkill()`, `closed` and idempotent `close()`.
- CLI parsing lives in the npm package and calls `start`; source runners pass their
  native startup handler to the same parser.
- The heavy server excludes standalone CLI, Studio, Playwright and browser downloads.
- `@dbx-tools/slides-server` imports `@dbx-tools/slides` as a workspace dependency;
  all startup schemas, option types, CLI parsing and wire contracts have one source.
- `@antfu/install-pkg` `^2.1.0` owns frozen Bun dependency installation in staging.
  Keep the application-level lock for the cache check, download and atomic publication.
- npm publication follows verified runtime publication and uses GitHub OIDC trusted
  publishing. Bootstrap credentials, if required, are temporary and stored only in
  the secret manager. Never commit or print credentials.

## Validation and release checklist

- [x] Shared schemas retain existing CLI/env precedence and refinements.
- [x] Installation tests cover concurrency, integrity, unsafe archives, failure and retry.
- [x] Real packed artifacts install, start, discover MCP, serve editor and skills, and close.
- [x] npm contents and declaration resolution pass consumer gates.
- [x] Existing native server checks and release tests pass.
- [x] Published GitHub artifacts match the tagged source commit and pinned digest.
- [x] Public GitHub consumer install, runtime download and Bunx CLI discovery work without a key.
- [ ] Trusted publisher configured and initial npm package published.
- [ ] npm tarball integrity matches the verified GitHub lightweight artifact.

## Validation checkpoint

The packed development artifacts passed installation and offline reuse, mounted editor
assets, MCP discovery, six namespaced skills and process cleanup. Publint is clean;
Are the Types Wrong passes for the documented ESM-only profile. The no-options startup
smoke passed on the Linux GitHub runner. It was skipped locally because another process
owns port 4321. The explicit-options local smoke passed; the existing process was not stopped.

npm is signed out in the automation browser. The maintainer is using Firefox for passkey
authentication. GitHub write authentication is already available; do not collect new tokens.

The first release build exposed a cold-start timeout: the skills library fetched a fresh
commit in 60.90 seconds, beyond the launcher's one-minute startup budget. Warm-cache smokes
passed. The launcher now allows five minutes by default, matching the skills library's
clone budget, and the packed smoke uses a fresh skill cache. The failed local-only
`v2026.12.8-dbx.19` tag is not published or moved; the corrected build uses the next tag.

The `v2026.12.8-dbx.20` artifacts passed cold-cache packed smokes and package-resolution
gates, and all six artifacts were uploaded to a GitHub draft. Bootstrap uses `npm stage publish`
with a temporary token that does not bypass 2FA. The maintainer approves the staged version
in Firefox. Normal releases retain direct tokenless OIDC publication.

The workflow supports `publish_npm=false` for an explicit GitHub-only release without
npm credentials. A later dispatch can verify the same published assets and complete npm
bootstrap. Read-only verification accepts published releases; upload mode remains draft-only.
Combining `bootstrap_npm=true` with `publish_npm=false` fails before publication.

The first GitHub-only workflow attempt stopped before publication because the workspace
Bun lockfile retained local mirror tarball URLs. A one-time bulk rewrite removed those
transport URLs without changing pinned versions or integrity hashes. No dbx-tools helper
or external dbx-tools package dependency was added; the only dbx-tools package dependencies
are this repository's own `@dbx-tools/slides` workspace contracts.
The machine's configured-registry frozen install passed; release tests prevent transport
URLs from returning. This does not change the tagged runtime or uploaded artifacts.

GitHub workflow run `48433831479` succeeded and published the release on December 9, 2026.
Its packed smoke passed on Linux, including no-options startup. The public tarball consumer
smoke independently passed on macOS with one actual runtime download, cache reuse, a fresh
commit-pinned skill cache, six skills, MCP discovery, mounted editor assets, CLI shutdown
and child-process cleanup. The public Bunx command resolved the package and displayed its
shared CLI help. The GitHub release's six asset digests are unchanged from the verified draft.

The heavy runtime SHA-256 is
`3e237b5faa2f41cfae62effa3bb4272f8250116d676269206cfb86e8de9aa3fc`.
The lightweight tarball SHA-256 is
`698bb0f2480595cf9353884809060cac5a5570332db60f4ba9939f3ad9f07696`.
The final focused release suite has 12 passing tests. No npm staging or publication ran.
