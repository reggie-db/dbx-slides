---
id: TASK-4
title: Merge upstream efc304f9 and repair the upstream sync workflow
status: In Progress
assignee:
  - '@opencode'
created_date: '2026-12-27T06:29:42Z'
updated_date: '2026-12-27T06:30:28Z'
labels:
  - upstream-sync
dependencies:
  - TASK-3
references:
  - https://github.com/reggie-db/dbx-slides/actions/runs/50905523757
priority: high
type: bug
ordinal: 4000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The weekly upstream-sync run of 2026-12-21 (run 50905523757) failed and opened no pull request. Its merge test found 16 conflicts, then moving automation/upstream-sync to the upstream commit answered HTTP 403, because upstream changed .github/workflows/check.yml and the workflow token may not push workflow changes. The fork was 148 commits behind; upstream had moved the studio from TanStack Start to Next.js 16.5 and replaced the toast and snackbar with one notice store. No earlier branch or pull request had this upstream range.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Upstream efc304f9 is merged into a topic branch from main with no conflict markers
- [x] #2 The fork's host notice, embedded chrome, default PPTX mode and MCP skills still work on the merged tree
- [x] #3 tsc -b, bun run check:server, the server smoke and the studio's next build pass
- [x] #4 Both workspace lockfiles install frozen and the dependency audit has no open advisory at high or above
- [x] #5 Every remaining vitest failure also fails on main
- [ ] #6 A scheduled or dispatched upstream-sync run opens a pull request when upstream changes a workflow file
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Merge upstream efc304f9 into fix/upstream-sync-efc304f9 and settle the 16 conflicts. 2. Align the Bun and pnpm catalogs and lockfiles. 3. Fix what the Next.js build and the server smoke find. 4. Make upstream-sync open a pull request when it may not push workflow changes.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Passed on the merged tree: tsc -b; bun run check:server; bun run smoke:server; the studio's next build, then pages, /mcp list_skills and a PDF export from next start; both lockfiles frozen; audit 0 open at high or above. Full vitest: 752 of 759 files pass. The 7 failing files also fail on main: packages/slides tests (bun:test under vitest), SKILL.md over 50 lines, the export renderer name, two brand lint tests that read commits absent from this clone, agent-gate (the fork's skill tools have no action entry), and a docs path named in TASK-3. Criterion 6 can only be checked after the merge, by dispatching upstream-sync. DOMPurify is pinned at 3.5.1: 3.5.2 was not on the registry, and its security fix is for SAFE_FOR_TEMPLATES, which this repository does not set. playwright-core 1.62.1 is no longer listed by the local registry, so a clean install there needs a cached copy.
<!-- SECTION:NOTES:END -->
