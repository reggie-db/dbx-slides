---
status: investigating
created: 2026-12-10
severity: high
specs: []
decisions: []
---

# npm latest points to the legacy dbx-slides version

## Outcome

Open. The registry tag must be corrected and the release workflow must prevent a legacy
publication from replacing the stable release as `latest`.

## Symptom

The stable dbx-slides release is `v0.1.0`, published on December 10, 2026. The registry contains
`@dbx-tools/slides@0.1.0`, but the package's `latest` dist-tag resolves to the later legacy build
`2026.12.8-dbx.20`.

An unpinned install such as `bun add @dbx-tools/slides` therefore selects the legacy build instead
of the stable semantic release.

`@dbx-tools/appkit-slides@0.11.53` is a separate integration package. Its managed sidecar resolves
the current GitHub release, and Lakespan's current development sidecar uses the `v0.1.0` source
commit. Those paths do not correct the npm package's dist-tag.

## Reproduction

1. Use the configured corporate package registry.
2. Query the package versions and dist-tags:

   ```bash
   bunx npm view @dbx-tools/slides versions dist-tags time --json
   ```

3. Observe that the response contains both versions but assigns `latest` to the legacy build:

   ```json
   {
     "versions": ["0.1.0", "2026.12.8-dbx.20"],
     "dist-tags": {
       "latest": "2026.12.8-dbx.20"
     }
   }
   ```

## Evidence

- GitHub release `v0.1.0` was published on December 10, 2026 at 06:46:06 UTC.
- `@dbx-tools/slides@0.1.0` was published on December 10, 2026 at 10:35:27 UTC.
- `@dbx-tools/slides@2026.12.8-dbx.20` was published later, at 14:16:40 UTC.
- The registry currently reports `2026.12.8-dbx.20` as `latest`.
- The `v0.1.0` GitHub release contains the `dbx-slides-0.1.0-bun.tar.gz`,
  `dbx-tools-slides-0.1.0.tgz`, and `dbx-tools-slides-server-0.1.0.tgz` assets and their checksums.

## Root cause

The registry state is confirmed. The later legacy publication assigned the default `latest`
dist-tag after `0.1.0` had been published. The exact workflow path that allowed a legacy version
to update the stable tag still needs confirmation.

## Fix

- Move the `latest` dist-tag to `@dbx-tools/slides@0.1.0`.
- Publish legacy calendar versions under an explicit non-default tag, or reject them once the
  stable semantic release line exists.
- Add a release check that verifies `latest` resolves to the selected stable release after
  publication.
- Keep the immutable legacy package available unless repository policy explicitly authorizes
  removal.

## Verification

Run:

```bash
bunx npm view @dbx-tools/slides version dist-tags --json
```

The command must report `0.1.0` for both the resolved version and the `latest` dist-tag. A clean
unpinned installation must then install `@dbx-tools/slides@0.1.0`.
