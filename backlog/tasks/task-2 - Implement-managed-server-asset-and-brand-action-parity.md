---
id: TASK-2
title: Implement managed-server asset and brand action parity
status: To Do
assignee: []
created_date: '2026-12-14T21:41:00Z'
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
- [ ] #1 The managed direct server registers asset.add with the same behavior and validation as the native CLI dispatcher
- [ ] #2 The managed direct server registers brand.set with revisioned writes and stale-revision handling
- [ ] #3 Packaged-runtime tests prove asset.add and brand.set succeed through the HTTP and MCP action surfaces
- [ ] #4 Consumers no longer receive declared-action milestone errors for supported asset and brand operations
<!-- AC:END -->
