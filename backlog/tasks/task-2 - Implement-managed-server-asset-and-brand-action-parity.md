---
id: TASK-2
title: Implement managed-server asset and brand action parity
status: Done
assignee:
  - '@opencode'
created_date: '2026-12-14T21:41:00Z'
updated_date: '2026-12-29T06:37:40Z'
labels: []
dependencies: []
references:
  - apps/server/src/server.ts
  - apps/cli/src/dispatch.ts
  - apps/cli/src/brand-actions.ts
type: bug
ordinal: 2000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Managed dbx-slides hosts advertise asset.add and brand.set but return declared-action milestone errors. Lakespan's repeatable RaceTrac rebuild must currently fall back to an embedded native SVG logo and per-slide brand styling because the managed server cannot persist the logo asset or deck-level brand kit.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The managed direct server registers asset.add through the native implementation with hosted intake rules: data URLs and allowlisted https URLs work, file paths, SVG, reused ids and source replacement are refused
- [x] #2 The managed direct server registers brand.set with revisioned writes and stale-revision handling
- [x] #3 Packaged-runtime tests prove asset.add and brand.set succeed through the HTTP and MCP action surfaces
- [x] #4 Consumers no longer receive declared-action milestone errors for supported asset and brand operations
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Use native brand and hosted image handlers on the scoped store. Refresh mirrored files for render and export. Package neutral templates from native components, update skills and contracts, verify both transports, isolation, fresh mirrors and template renders.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Criterion 1 originally asked for the same validation as the CLI. It was reworded because this server is multi-user and must refuse caller file paths. The production contact sheet timeout was not reproduced locally.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Registered asset.add, slide.setBackgroundPicture, brand.get/set/reset and font.list on the managed server, shipped blank and three neutral templates in the packaged runtime, updated the authoring skills, bounded the contact sheet wait and made build quality work. Verified with check:server (disk and PostgreSQL), smoke:server and the packaged install smoke over HTTP and MCP.
<!-- SECTION:FINAL_SUMMARY:END -->
