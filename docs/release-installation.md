# Release installation contract

## Lightweight launcher and embedded runtime

New embedding consumers use `@dbx-tools/slides` from npm. It owns options, schemas,
the `dbx-slides-server` CLI, `init()` and `start()`. The server workspace imports the
package through `workspace:*`; both artifacts are built from the same tagged commit.
See [the package API](../packages/slides/README.md).

Each release also contains two npm-format tarballs and their SHA-256 sidecars:

- `dbx-tools-slides-<version>.tgz`: the lightweight package published unchanged to npm.
- `dbx-tools-slides-server-<version>.tgz`: the prebuilt embedded runtime, release format 3.
  It contains the IPC child, editor assets, seed deck and frozen runtime dependencies
  manifest. It excludes the standalone CLI, full Studio, Playwright and browser downloads.

The lightweight package's generated `runtime.json` pins the heavy artifact by repository,
version, full source commit and SHA-256. `init()` verifies, stages and prepares it under
a loqkit check-lock-check location lock. `@antfu/install-pkg` executes Bun in the isolated
staging directory, never the embedding application's dependency directory.
Completed caches are scoped to release identity, platform, architecture and Bun version.
They live under `~/.dbx-tools/slides/<identity-hash>` by default; `init({ cacheDir })`
or `DBX_SLIDES_CACHE_DIR` overrides the root without changing the host's dependencies.
Skills remain in a separate commit-keyed cache and are fetched at boot when absent.

Before npm bootstrap, install the lightweight package directly from the matching release:

```sh
bun add https://github.com/reggie-db/dbx-slides/releases/download/v<version>/dbx-tools-slides-<version>.tgz
```

Its package name and API are unchanged. First use downloads the pinned server artifact;
it does not require a GitHub key for a public release.

The CLI can also run directly from that tarball without adding a host dependency:

```sh
bunx --bun --package \
  https://github.com/reggie-db/dbx-slides/releases/download/v<version>/dbx-tools-slides-<version>.tgz \
  dbx-slides-server --port 0
```

`--help` lists the shared options without downloading or starting the heavy runtime.

`bun run release` builds both packages locally from the annotated tag, smoke-tests them
in a disposable consumer and uploads the exact artifacts to the draft release.
It fetches origin's tags, selects the highest stable `vX.Y.Z` tag and increments its patch
version. If no stable semantic tag exists, it starts at `v0.1.0`; legacy `-dbx.N` tags are
ignored. Use `--bump minor|major` for a larger increment or `--dry-run` to inspect the next tag.
Pending changes are committed before merging into updated `main`. Git checks merges for
conflicts; conflicts, an unfinished operation or another worktree holding `main` stop the
release before any new tag or publication.
`release.yml` verifies the assets, publishes GitHub first, then uses npm trusted publishing
with `id-token: write` and provenance. Retries compare the existing npm tarball's integrity;
they never overwrite an npm version or move a release tag. npm publication accepts only the
newest stable `vX.Y.Z` tag. Legacy and prerelease tags are GitHub-only. An existing version's
matching integrity does not complete a release: the workflow also assigns `latest`, checks the
registry tag, and installs the exact version with Bun in a clean disposable consumer against
the public registry. npm may acknowledge a publish or tag update before processing completes.
The workflow waits up to eight minutes for matching metadata and fresh installs. An integrity
mismatch fails immediately; expiry of the availability window fails without republishing.
Verification uses separate empty caches for pinned and unpinned installs. A corporate mirror's
metadata can differ from public npm; local mirror queries alone do not verify public availability.
Changing `latest` does not upgrade consumers whose manifest or lockfile pins an older version.

Set `publish_npm=false` when dispatching `release.yml` to publish GitHub assets without
npm credentials. npm publication remains enabled by default. Once npm is configured,
dispatch the same tag again with `publish_npm=true`; the workflow re-verifies the published
GitHub assets without replacing them, then publishes or stages the exact lightweight tarball.
`bootstrap_npm=true` requires `publish_npm=true` and explicitly uses the repository's
`NPM_TOKEN` secret for a direct initial publish. It does not stage a version.
Use `bun run release --bootstrap-npm` only when npm trusted publishing has not yet been
configured for this package; the ordinary command uses OIDC. This opt-in also supplies the
token for a required `latest` dist-tag correction. Remove the secret after OIDC is configured.

The committed Bun workspace lockfile uses empty registry transport fields, preserving pinned
versions and integrity hashes while honoring each installer's configured registry. Do not
commit local mirror URLs. The runtime artifact's dependency lock is also registry-independent.

Configure npm's GitHub trusted publisher with owner `reggie-db`, repository `dbx-slides`,
workflow filename `release.yml`, no environment, and permission for direct `npm publish`.
No long-lived npm token is used by
the default OIDC path. Initial package creation/publication and passkey-protected npm account
configuration require an authenticated maintainer. Do not store a bootstrap token in
the repository or workflow; use the project's secret manager if one is needed temporarily.
The explicit `bootstrap_npm=true` workflow input publishes the first version with
`npm publish`, using the temporary `NPM_TOKEN` repository secret.
The token needs package write access and permission to publish without an interactive
2FA challenge. If npm rejects the token or requires interactive approval, the workflow
fails instead of silently staging a version.
Bootstrap is off by default and is never an automatic fallback for failed OIDC authentication.
Delete the GitHub secret and revoke the token afterward. Subsequent releases use direct
trusted publishing without a token, unless the maintainer chooses staged releases instead.

## Legacy application archive

Release format 2 contains prebuilt JavaScript and resources. It has no installed dependencies
and is not compatible with a format 1 installer that expects `apps/server/src/main.ts` or a
platform-specific archive. Consumers must select `dbx-slides-<version>-bun.tar.gz`, verify its
sibling SHA-256 file and validate `release.json` against the requested tag and revision.
No platform or architecture is claimed by the JavaScript artifact. Native package compatibility
is determined at installation; only the current native runtime is exercised by local validation.

The manifest includes:

```json
{
  "formatVersion": 2,
  "name": "dbx-slides",
  "version": "<version>",
  "revision": "<source commit>",
  "runtime": {
    "name": "bun",
    "minimumVersion": "<minimum Bun version>",
    "dependencies": "package.json",
    "lockfile": "pnpm-lock.yaml",
    "prepare": "prepare.mjs",
    "ready": ".runtime-ready.json"
  },
  "entrypoints": {
    "cli": "bin/dbx-slides",
    "server": "bin/dbx-slides-server",
    "serverModule": "apps/server/run.mjs",
    "defaultDeck": "decks/dbx-tools",
    "skills": { "repository": "reggie-db/dbx-slides", "commit": "<full-build-sha>" }
  }
}
```

All paths are relative to the extracted `dbx-slides` directory. Validate containment, including
resolved symlinks, before executing a manifest-selected file. The shell entrypoints call Bun;
`serverModule` is the JavaScript entrypoint for parents that launch Bun directly. Both establish
the packaged resource directories before loading application modules. Do not launch the inner
`dist/main.mjs` files directly.

## Installer lifecycle

Use the parent's existing installation lock and staging/cache owner:

1. Resolve an exact version. Use a versioned destination, additionally keyed by host platform and
   architecture because the completed dependency tree is native even though the archive is not.
2. Check the parent's accepted installation, including the readiness file. Reuse it when valid.
3. Under the same lock, recheck before downloading, verify checksum and identity, then extract into
   a disposable staging directory. Never prepare dependencies in an accepted live installation.
4. Run `bun <staged-root>/<runtime.prepare>` with the staged package as `cwd`. This checks the Bun
   minimum, performs the frozen production install, validates required dependencies and atomically
   writes the readiness file. Registry configuration is inherited. No application compilation or
   Chromium download occurs. Do not log the child's environment or persist registry credentials.
5. Validate the selected server module, seed manifest and readiness file in staging. Atomically
   publish the complete directory with the parent's existing replacement/rollback procedure.
6. On failure, discard staging; retain the last accepted installation. An absent readiness file is
   never evidence of a complete install. The next attempt may rerun preparation safely.

The preparation command deliberately does not create another cache or interprocess lock. Calling
it inside the parent's existing locked selector/preparation hook gives concurrent callers one
installation attempt and preserves the parent's atomic replacement semantics. Standalone users
should run setup once before launching concurrent processes.

The readiness signature covers package metadata, lockfile, revision, host platform/architecture
and Bun version. Explicitly rerunning preparation also checks Sharp, jsdom and Playwright before
reusing it; a missing or invalid dependency triggers installation again. The marker contains no
credentials. It is installation state and must not be republished in a release archive.

## Dependency boundary

- `sharp` stays external because it loads host-specific image-processing addons.
- `jsdom` stays external because the server sanitizer loads its DOM implementation dynamically.
  DOMPurify and the application sanitizer are bundled.
- `playwright-core` stays external because its packaged loader and browser protocol resources do
  not form a self-contained application bundle. Its package does not install Chromium.
- Paper shader distribution resources are copied into `resources/paper`; application shader code
  is bundled. Fonts, theme CSS, calibration data and generated contracts are also copied.
- Optional Turboslide native/wasm effects and serverless Chromium are not installed automatically.
  The existing TypeScript effects backend and configured/system Chromium discovery remain in use.

Skill files are not copied into the archive. The release launcher pins GitHub skill loading to
the build commit; boot reuses a validated commit-keyed cache or downloads the missing snapshot.
The pin can be overridden independently with `--skills-commit` or `DBX_SLIDES_SKILLS_COMMIT`.
See [Skills over MCP](mcp-skills.md) for options, offline cache reuse and discovery.

Pinned versions are owned by `scripts/runtime-package/package.json` and its registry-independent
lockfile. The application builder checks root versions against the workspace catalog and refuses
stale values. Update the package's lockfile with the configured registry when those roots change.

## Validation

`bun scripts/smoke-application.ts --root <prepared-root>` exercises the extracted server and CLI
with runtime compilation disabled. Add `--browser` for an actual headless viewer/editor smoke;
set `TURBOSLIDE_CHROME` when using an installed Chrome. It takes the shared browser-test lock and
starts only an ephemeral server. It never uses fixed-port dev services.

`bun scripts/smoke-slides-package.ts --client <release-tarball-url>` installs the lightweight
package in a disposable consumer, fetches the actual public GitHub server artifact, verifies
the isolated runtime and cold skill cache, checks MCP/editor routes, and closes its processes.
Use `--server <local-tarball>` only to substitute the download before a release is public.
Progress goes to stderr, including stage start, completion or failure, elapsed time, and
15-second heartbeats during asynchronous waits. The cold skill-fetch stage names its
repository and exact commit. A heartbeat indicates that the stage is still pending,
not that bytes are being transferred. Final JSON results remain on stdout.
