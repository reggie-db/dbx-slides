---
status: accepted
date: 2026-12-09
supersedes: []
---

# 0001. Distribute slide components as a self-contained skill

## Context

The native component research produced 30 editable compositions and one preview deck.
An authoring model needs descriptions, input locations and individual resources, not the
entire preview document or all research notes in its context. Content changes should not
require a new dbx-slides engine release.

## Decision

Publish one optional skill in `skills/databricks-slide-components/` in the public repository.
Its compact catalog selects a component card and native `Slide` JSON resource. Required input
pointers come from the native block catalog. Brand presets are native `BrandKit` records.
The native action table, dispatcher, revision checks and target-deck routing own execution.
Do not register a synthetic MCP tool for each composition.

Use Git commit SHA as the content snapshot identifier. Install the skill directory with an
existing skill installer or a pinned sparse checkout. No application release, package registry,
startup download, host gallery registration or default-template change is required.
An application archive may include a snapshot because it already packages `skills/`; this
does not make an application version the content update mechanism.

The example deck remains an optional preview and development fixture. Narrative recipes
select components in an intentional order; they do not create another renderer or mutation
path. Use the existing deck pack/unpack and template actions if a host needs a gallery deck.

## Consequences

- Skill installation carries the catalog, selected-resource paths, slide assets, presets and
  instructions together. Nothing essential depends on an adjacent repository directory.
- Load only the catalog and chosen card/resource. Thirty component-specific skills would
  duplicate instructions and increase discovery context.
- JSON assets remain reviewable in Git. Do not commit derived ZIP files, private originals,
  logos, customer claims, local renders or runtime state.
- A pinned commit provides reproducible content, not a promise of compatibility with every
  older engine. Discover the target contract, validate and render the actual authored deck.
- Keep source composition, preview and skill assets synchronized through the existing
  composition generator and deterministic tests.

## Alternatives considered

- Application-release-only distribution: couples content updates to engine upgrades.
- A deck as the only interface: loads unrelated slides and hides individual input contracts.
- One tool per component: duplicates native execution and expands the tool list.
- Release ZIP assets as the source of truth: obscures diffs and adds a publication dependency.
  Native bundles can be generated later as optional transport artifacts.

## Naming clarification, 2026-12-09

The content skill is now `skills/dbx-slides-business-value/`. Its catalog and individual slides
use objectives, outcomes and business value terminology. The optional brand preset uses
dbx-tools identity colors. The preview has no brand override by default. These clarifications
change the initial name and example identity, not the accepted distribution or execution decision.

## MCP distribution clarification, 2026-12-09

The native MCP server now publishes repository skills through one read-only registry with
extension methods, ordinary resources and three compatibility tools. Content remains in
`skills/`; there are no component-specific execution tools or maintained MCP content copies.

At the user's request, release archives now record their build commit instead of copying
`skills/`. Boot uses a complete commit-keyed cache snapshot or installs the missing snapshot
from GitHub through the `skills` library. An explicit full commit can update content independently
of the engine. This supersedes the earlier optional archive-copy statement and adds an optional
startup download, while preserving Git as the source of truth and the native action table as
the execution owner. See [Skills over MCP](../mcp-skills.md) for the operational contract and
current protocol compatibility boundary.

## Fork skill namespace and authoring clarification, 2026-12-09

All current skill names and directories now use `dbx-slides-`, including
`dbx-slides-business-value`. The original content-skill path above describes an earlier revision.
Resources remain relative to each skill and are discovered from actual frontmatter.

The fork adds `dbx-slides-authoring` for explicit targets, native template and brand reuse,
ordered revisioned writes and final-check barriers. Reusable workflow guidance now lives with
the native service rather than depending on a dbx-tools host skill. Branding structures and
visual-quality procedures remain in their existing specialized skills.

The upstream Studio browser skill is no longer distributed. The managed dbx-tools consumer uses
the lightweight Bun editor at `/editor?deck=<id>`, which does not expose the separate full Studio
application's browser adapter. This removes a misleading installed workflow without removing
the editor or the upstream application. Older commit-pinned skill snapshots remain immutable.
