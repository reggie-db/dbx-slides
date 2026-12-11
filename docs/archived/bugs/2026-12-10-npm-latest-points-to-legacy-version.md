---
status: done
created: 2026-12-10
severity: high
specs: [docs/release-installation.md]
decisions: []
closed: 2026-12-10
---

# npm latest points to the legacy dbx-slides version

## Outcome

Released `@dbx-tools/slides@0.1.1` and verified public npm `latest=0.1.1`, matching artifact
integrity, and fresh pinned and unpinned Bun installs in Actions run `48709146522`.
The workflow now rejects legacy and older stable npm publications and waits for npm processing.
The corporate mirror still reports the legacy tag; its state is separate from this verified
public release. Consumers locked to `0.1.0` are not upgraded by changing `latest`.

## Symptom

At investigation start, the stable GitHub release was `v0.1.0`, published on December 10, 2026.
The corporate registry contained `@dbx-tools/slides@0.1.0`, but its `latest` dist-tag resolved
to the later legacy build `2026.12.8-dbx.20`. Public availability of `0.1.0` was not established.

An unpinned install such as `bun add @dbx-tools/slides` therefore selects the legacy build instead
of the stable semantic release.

`@dbx-tools/appkit-slides@0.11.53` is a separate integration package. Its managed sidecar resolves
the current GitHub release. At investigation start, Lakespan's development sidecar used the
`v0.1.0` source commit. Those paths do not correct the npm package's dist-tag.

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
- At investigation start, the corporate registry reported `2026.12.8-dbx.20` as `latest`.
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

`release.yml` allowed a legacy tag to run with `publish_npm=true` and unconditionally passed
`--tag latest` to `npm publish`. The later legacy publication could therefore replace the
semantic release's tag. On a retry of an existing version, its integrity check skipped the
publish and never repaired a displaced tag. Separately, `v0.1.0` had a failed public npm
publication, so its availability in the corporate mirror did not establish public availability.
Immediate verification also failed during npm's asynchronous processing of accepted writes.

## Fix

- Publish `@dbx-tools/slides@0.1.1` as the final `latest`. After the original-artifact `0.1.0`
  recovery attempt, the user directed the next attempt to bump the version instead.
- Reject npm publication of legacy or older stable tags. Keep their GitHub-only release path.
- On every npm run, including an immutable-version retry, assign `latest` to the newest stable
  version; verify the tag and a clean consumer install from the public registry.
- Wait for asynchronous npm processing with a bounded availability check; never treat a
  publish or tag-change acknowledgement alone as verification.
- Treat the pinned `0.1.0` consumer separately; moving `latest` does not upgrade its exact
  dependency. No sibling repository or lockfile was changed in this release.
- Keep the immutable legacy package available unless repository policy explicitly authorizes
  removal.

## Verification

Actions run `48709146522` completed successfully on December 11, 2026 at 03:59 UTC
(December 10 at 22:59 America/New_York):

- GitHub latest is the published, non-prerelease `v0.1.1`.
- Public npm `latest` resolved to `0.1.1` and its SHA-512 integrity matched the exact
  GitHub release tarball.
- Fresh pinned `bun install` and unpinned `bun add --exact @dbx-tools/slides` installed
  `0.1.1` using separate empty caches on the GitHub-hosted runner.
- The bounded check retried processing delays, including one transient version-resolution
  failure, then passed without republishing.
- Release tests passed: 29 tests. The fork check and both artifact smokes passed before release;
  PostgreSQL integration tests and the occupied default-port smoke were explicitly skipped.

After completion, `bunx --no-install npm view @dbx-tools/slides version dist-tags --json
--prefer-online` against the configured corporate registry still returned the legacy tag.
Corporate mirror synchronization and public pinned `0.1.0` installation were not verified.
Neither limitation changes the successful public `0.1.1` release and clean-install checks.
