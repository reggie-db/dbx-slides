---
status: done
created: 2026-12-08
specs: [README.md, docs/release-installation.md]
decisions: []
closed: 2026-12-08
---

# Prebuilt application and lazy runtime dependencies

## Outcome

Implemented release format 2 with prebuilt application assets, minimal pinned runtime dependencies
and verified local/uploaded archive reuse. Clean-tag packaging, extracted runtime preparation,
HTTP/CLI behavior and an actual headless editor/viewer smoke passed without runtime compilation.

## Scope

User-authorized implementation of the original scratch enhancement, refined on 2026-12-08 to
prebuild all application JavaScript and browser assets. This repository owns the release and its
preparation command. Consumer repositories remain independent and are not edited or release gates.

## Implementation

- Browser editor JavaScript/CSS, brand CSS and the standalone viewer runtime are prebuilt. The
  packaged server has no startup compilation fallback. Source development retains its existing
  on-demand browser build.
- Bun bundles server/CLI application modules and bundle-safe dependencies. Runtime resources
  include fonts, theme CSS, shader distribution files, calibration data, generated contracts,
  skills and only the configured default seed.
- Release format 2 is one `-bun.tar.gz` JavaScript application archive, without `node_modules`,
  native addons or host platform metadata. It does not promise additional platform support.
- The pinned external dependency roots are Sharp, jsdom and Playwright Core. Sharp is native;
  the other two retain their package-owned runtime loading/resources. Optional native effects
  remain on their existing TypeScript fallback. Chromium is a separate runtime prerequisite.
- `prepare.mjs` performs a frozen Bun production install using the consumer's registry, checks
  the native image operation, DOM runtime and browser API, then atomically writes a readiness
  signature. Repeated preparation validates and reuses a complete install.
- A registry-independent pnpm lockfile is consumed by Bun directly. This avoids shipping the
  development machine's localhost registry URLs from Bun's custom-registry lockfile output.
- The parent owns locking, cache validation and atomic publication. Preparation runs only in its
  staging directory under its existing installation lock. No second cache or lock is introduced.
- The release coordinator and builder reuse exact verified local assets before building. The
  coordinator also reuses uploaded draft assets. Missing assets are built locally unless disabled;
  invalid assets fail with removal/rebuild instructions. Existing public releases are unchanged.
- GitHub has one explicit-dispatch verification/publication job. It never installs workspace
  dependencies, builds application code or requires a second platform asset. Weekly upstream
  detection remains unchanged. Push/PR/tag triggers are absent.

## Validation

- Native server and release verifier tests; targeted server/render/font typechecks and strict
  release-script typechecks.
- Actual extracted package starts from an unrelated directory, with no source checkout and with
  runtime compilation/transpilation poisoned. Browser editor/viewer, prefixed fonts/assets,
  HTTP actions and CLI HTML output are exercised.
- Preparation reuse leaves the readiness file untouched and performs no install. A frozen-lock
  staging failure leaves no readiness file and does not change the accepted package.
- Focused headless browser smoke uses the shared lock and ephemeral native server. It validates
  editor hydration and the 296px viewer toolbar. No fixed-port service is touched.
- Local archive reuse, corruption, manifest identity/runtime checks and rejection of installed
  native dependencies are covered in deterministic verifier tests.

## Final verification

- [x] Complete clean-tag builder passed from commit `c688fea`, using a temporary local-only
      annotated tag. The tag was removed after verification and was never pushed.
- [x] Second builder invocation reused the exact verified archive with an unchanged SHA-256.
- [x] Archive creation excludes extended attributes and AppleDouble sidecars. A regression test
      inspects decompressed archive bytes because macOS tar hides those entries when listing;
      the initial Linux publication verifier exposed this cross-platform packaging issue.
- [x] Native server/release tests: 48 passed, one live PostgreSQL test skipped without configured
      integration credentials. Targeted typechecks, strict script typechecks, ESLint, formatting
      and extracted HTTP/CLI/runtime preparation smokes passed.
- [x] Actual headless browser smoke passed with runtime compilation disabled, including editor
      hydration, file-action suppression, prefixed resources and the 296px viewer toolbar.
- [x] Current behavior and independent installer responsibilities are documented in the README
      and installation contract. Project-docs lint reports existing historical broken links;
      no findings refer to this enhancement or its current reference documentation.

## Consumer contract

The caller must validate checksum/revision, prepare under its existing installation lock, require
readiness and entrypoint files, then atomically publish staging. The native implementation and
scope are documented in [the installation contract](../../release-installation.md). Adoption and
concurrency/rollback testing in any external installer belong to that installer and are not
claimed as verified here. No consumer repository or published release was modified for this work.
