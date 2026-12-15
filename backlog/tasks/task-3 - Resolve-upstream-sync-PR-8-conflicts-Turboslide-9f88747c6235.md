---
id: TASK-3
title: 'Resolve upstream sync PR #8 conflicts (Turboslide 9f88747c6235)'
status: In Progress
assignee: []
created_date: '2026-12-15T19:45:32Z'
labels:
  - upstream-sync
dependencies: []
priority: high
type: bug
ordinal: 3000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The weekly upstream-sync workflow opened PR #8 (automation/upstream-sync, upstream 9f88747c6235) with compatibility result 'conflict'. Upstream moved 60 commits past the fork's merge base (61a3e1e6). Eight files conflicted: README.md, docs/README.md, apps/cli/src/commands/deck.ts, apps/studio/content/docs/agents/skills.mdx, apps/studio/src/components/site/pages-copy.ts, packages/schema/src/actions.ts, packages/agent/generated/mcp-tools.json, and the deleted skills/turboslide-studio/references/browser-api.md. The resolution lives on fix/upstream-sync-conflicts-9f88747c. Because the automation branch is a force-reset pointer at the raw upstream sha, the conflict cannot be fixed on that branch; the fix must merge into main from a topic branch.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The upstream commit 9f88747c6235 is merged into a topic branch off main with no conflict markers
- [ ] #2 The fork's deck-actions.ts extraction keeps upstream's deck.copy atRevision behavior
- [ ] #3 skills/turboslide-studio stays removed and no docs claim four skills
- [ ] #4 generate:contracts leaves no diff and the README action count equals ACTION_IDS.length
- [ ] #5 tsc -b for packages/export, apps/cli and apps/server, export tests, server tests, CLI build and prettier pass
- [ ] #6 The upstream-sync workflow reports 'passed' after the fix merges, or is changed so a conflict is resolved on a topic branch
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Verified locally: tsc -b packages/export apps/cli apps/server clean; @turboslide/export 165 pass; @dbx-tools/slides-server 67 pass; CLI build ok; prettier clean; vitest apps/cli, packages/agent, packages/schema, apps/studio docs/site/routes pass except the skills line-limit test. Pre-existing on main, not caused by the merge: packages/agent/src/__tests__/skills.test.ts enforces SKILL.md <= 50 lines, but dbx-slides-authoring (52), dbx-slides-presentation-design (58) and dbx-slides-verify (51) exceed it, so the check workflow's 'Public skill tests' step fails on any PR. Full-repo tsc -b also reports fumadocs PageData type errors under apps/studio/src/docs and components/docs until the fumadocs .source collection is generated (a vite build step); these are unrelated to the merge. Follow-ups: fix the three over-long SKILL.md files or raise the limit; make upstream-sync open the PR from a merge branch so conflicts are resolvable in the PR.
<!-- SECTION:NOTES:END -->
