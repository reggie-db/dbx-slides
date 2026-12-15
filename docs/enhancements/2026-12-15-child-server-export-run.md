---
status: active
created: 2026-12-15
specs:
  - ../pptx.md
  - ../../packages/slides/README.md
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

`export.run` is registered in the embedded server's dispatcher and packaged into
`@dbx-tools/slides-server` with `playwright-core`, shared batch/merge orchestration
(`@turboslide/export/batch/jobs`), and the `ExportReport | ExportBatchResult`
action output contract. Server integration tests, focused batch/MCP tests, and
`bun run smoke:server` pass. The packaged launcher/server smoke in
`scripts/smoke-slides-package.ts` gates publication; release validation is in progress.

## Notes

- The action's input schema already covered the hosted `batch` and `merge` fields;
  the output schema now includes `exportBatchResultSchema` for intermediate batch
  steps while preserving `ExportReport` for single-call and merged exports.
- `export.check` remains a CLI read-back action and is used by server and release
  tests to verify exported `.pptx` packages.
