---
status: done
created: 2026-12-15
specs: [docs/pptx.md, packages/slides/README.md]
closed: 2026-12-15
---

# Register `export.run` in the embedded child server

## Problem

The `export.run` action is declared in the action table with `milestone: "M2"`, but
the embedded child server (`apps/server/child.mjs`, shipped as the
`@dbx-tools/slides-server` release artifact) never registers a handler for it. A
hosted consumer that dispatches `export.run` over HTTP receives a 501 with the
message "`export.run` is declared in the action table and lands in M2".

Verified against every installed release from `2026.12.8-dbx.8` through
`2026.12.8-dbx.20`: none register the handler. The CLI path (`turboslide export`)
and the studio route (`POST /api/export/:deckId`, job-based) both implement the
export, so only the child-server dispatch is missing.

## Impact

Embedding hosts that render the deck through the child server's editor iframe and
call the action contract directly (for example Lakespan's export-to-PowerPoint
button) cannot export. Their only workaround today is shelling out to the CLI
against the deck directory.

## Outcome

Released in v0.1.2 (GitHub and npm `latest`). `export.run` is registered in the embedded
server's dispatcher over HTTP and MCP, with batch and merge handled by the shared engine
(`@turboslide/export/batch/jobs`) that Studio now uses too. The action output is
`ExportReport | ExportBatchResult`, `playwright-core` ships in the embedded runtime, and exported
files stay downloadable until their job expires. Verified by `apps/server/test/exports.test.ts`,
`packages/export/src/batch/jobs.test.ts`, `bun run check:server`, `bun run smoke:server` and the
packaged launcher/server smoke, which exports a PPTX over HTTP and MCP from the installed runtime.

## Notes

- The action's input schema already covered the hosted `batch` and `merge` fields;
  the output schema now includes `exportBatchResultSchema` for intermediate batch
  steps while preserving `ExportReport` for single-call and merged exports.
- `export.check` remains a CLI read-back action and is used by server and release
  tests to verify exported `.pptx` packages.
