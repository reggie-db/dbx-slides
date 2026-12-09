# Release installation contract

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
