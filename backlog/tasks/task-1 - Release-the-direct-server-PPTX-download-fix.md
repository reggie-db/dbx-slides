---
id: TASK-1
title: Release the direct-server PPTX download fix
status: To Do
assignee: []
created_date: '2026-12-14T21:40:59Z'
labels: []
dependencies: []
references:
  - apps/server/src/server.ts
  - apps/server/src/editor.tsx
type: bug
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The packaged dbx-slides 0.1.1 runtime at revision 969b897 still routes the editor Download action to the declared-only export.run contract and returns 'export.run is declared in the action table and lands in M2'. Main already contains commit 95517d2 with the direct-server export handler, but the @dbx-tools/slides runtime used by managed AppKit hosts has not published that fix.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The published dbx-slides runtime used by @dbx-tools/slides contains commit 95517d2 or an equivalent export.run handler
- [ ] #2 Downloading a native PPTX from the direct server editor returns a file instead of a declared-action error
- [ ] #3 A packaged-runtime smoke test exercises the editor download path and verifies the exported PPTX file
<!-- AC:END -->
