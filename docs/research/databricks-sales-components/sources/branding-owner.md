---
source_id: branding-owner
title: 'dbx-tools branding owner audit'
author_or_publisher: 'dbx-tools repository'
source_type: observation
evidence_level: primary
independence_group: dbx-tools-source
url_or_path: '../dbx-tools/packages/js/shared/core; ../dbx-tools/packages/js/ui; ../dbx-tools/packages/js/node/appkit-generator'
published_or_updated: 'not stated'
accessed: 2026-12-09
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# dbx-tools branding owner audit

## Score rationale

- Credibility: 5/5 for the design or implementation directly observed, not for unverified business claims.
- Recency: local snapshot inspected 2026-12-09. Historical design does not establish current product naming.
- Relevance: directly informs component selection, provenance, portability, or ownership.

## Key evidence

- Inspected current 0.11.51 package exports and source, not only generated catalog summaries.
- Shared `src/brand-utils.ts` owns `BrandContextSchema` and schema-derived public types; `src/index.ts` exports parser/contracts.
- `brand-utils.ts:80-88,158-174`: baseline/expected/range chart colors already exist.
- `brand-utils.ts:91-115`: stacks/metrics plus singular optional webFont.
- UI AppKit `src/branding/brand-bridge.css:19-23,61-85` intentionally leaves dark neutrals unmapped.
- Appkit generator `src/assets.ts:332-377`: discovery may use social metadata and returns a light asset.
- `src/config.ts:21-30,84`, `src/generate.ts:210-279`: font embedding is explicitly configured, off by default.

## Claim effects

Supports the scoped design/ownership findings in the [evidence matrix](../evidence-matrix.md).
Does not establish sales effectiveness, customer ROI, or whether a human or model authored a layout.

## Limitations and incentives

Read-only audit. Package APIs can change. Dark logo, onPrimary asset, source provenance and visual references already exist and must not be proposed as absent. See the prioritized owning-library proposal, not a local replacement schema.
Do not treat multiple Databricks decks as independent corroboration of business claims.
Private originals and renders remain under ignored `.turboslide/component-research/`.

## Follow-up

Refresh when the source hash or referenced owner changes. See [refresh targets](../refresh-targets.md).
