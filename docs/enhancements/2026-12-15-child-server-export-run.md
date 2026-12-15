---
status: open
created: 2026-12-15
specs:
  - ../pptx.md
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

`export.run` (and ideally `export.check`, currently `transports: ["cli"]` only) is
registered in the child server's dispatcher and returns the `ExportReport` over the
hosted transport, with the same batch/merge behavior the studio route exposes.

## Notes

- The action's input/output schemas already cover the hosted case, including the
  hosted-only `batch` and `merge` fields, so no contract change is expected.
- The studio implementation (`apps/studio/src/routes/api/export.$deckId.ts`,
  `apps/studio/src/server/export-jobs.ts`) is the reference for job orchestration
  and capability refusal (`export`, `exportNotes`, `readSkipped`).
