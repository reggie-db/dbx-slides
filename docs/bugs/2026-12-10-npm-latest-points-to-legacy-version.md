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
- Those npm metadata and tarball observations came from the configured corporate mirror, not
  from a fresh public-registry consumer. A clean local pinned install also succeeds there.
- `dbx-tools` Actions run `48702235996`, at commit
  `054a1216dab57ae319812dd525a37f9a7a0a4c80`, failed fetching the public `0.1.0` tarball.
- The `v0.1.0` release workflow run `48489863410` published GitHub assets but failed npm
  publication with `ENEEDAUTH`. Mirror availability alone does not establish public publication.
- Recovery run `48708034482` used the original `0.1.0` GitHub tarball. Public npm returned
  `E404` for the version, then accepted both `npm publish` and `npm dist-tag add`, with notices
  that processing may take a few minutes. The immediate verification still saw the legacy tag
  and failed. Publication acknowledgement is not an availability check.

## Root cause

The registry state is confirmed. The later legacy publication assigned the default `latest`
dist-tag after `0.1.0` had been published. `release.yml` allowed a legacy tag to run with
`publish_npm=true` and unconditionally passed `--tag latest` to `npm publish`. On a retry of an
existing version, its integrity check skipped the publish and never repaired a displaced tag.

## Fix

- Restore public availability of the original immutable `0.1.0` package for consumers pinned
  to it, then publish `@dbx-tools/slides@0.1.1` as the final `latest`.
- Reject npm publication of legacy or older stable tags. Keep their GitHub-only release path.
- On every npm run, including an immutable-version retry, assign `latest` to the newest stable
  version; verify the tag and a clean consumer install from the public registry.
- Wait for asynchronous npm processing with a bounded availability check; never treat a
  publish or tag-change acknowledgement alone as verification.
- Check the pinned `0.1.0` tarball separately; the reported `dbx-tools` CI run used an exact
  dependency, so moving `latest` does not resolve a missing tarball for that version.
- Keep the immutable legacy package available unless repository policy explicitly authorizes
  removal.

## Verification

Run:

```bash
bunx npm view @dbx-tools/slides version dist-tags --json
```

The command must report `0.1.1` for both the resolved version and the `latest` dist-tag. A clean
unpinned installation must then install `@dbx-tools/slides@0.1.1`. The pinned `0.1.0` install
is a separate check for consumers still locked to the earlier version.
