---
source_id: native-owner
title: 'Native Turboslide contracts and render behavior'
author_or_publisher: 'Turboslide repository'
source_type: observation
evidence_level: primary
independence_group: native-source
url_or_path: 'packages/schema/src; packages/render/src; packages/headless/src; apps/cli/src'
published_or_updated: 'not stated'
accessed: 2026-12-09
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Native Turboslide contracts and render behavior

## Score rationale

- Credibility: 5/5 for the design or implementation directly observed, not for unverified business claims.
- Recency: local snapshot inspected 2026-12-09. Historical design does not establish current product naming.
- Relevance: directly informs component selection, provenance, portability, or ownership.

## Key evidence

- Existing `Slide`, `DeckDocument`, `BrandKit`, `Block`, validation and block text-pointer contracts reused directly.
- Existing `slide.insert`, `slide.import`, `block.set`, `brand.set/reset`, `deck.set`, and `template.create` actions own writes.
- `CONTENT_BOX` and canvas bounds come from the native render contract. Native chart kinds do not include waterfall.
- Library uses native freeform text, boxes, shapes, rules, tables and charts. No HTML/raster escape or external renderer introduced.

## Claim effects

Supports the scoped design/ownership findings in the [evidence matrix](../evidence-matrix.md).
Does not establish sales effectiveness, customer ROI, or whether a human or model authored a layout.

## Limitations and incentives

Verification is of local source fixtures and Chrome rendering. It does not prove a deployed host has this catalog, that all customer text fits, or that PPTX export was tested.
Do not treat multiple Databricks decks as independent corroboration of business claims.
Private originals and renders remain under ignored `.turboslide/component-research/`.

## Follow-up

Refresh when the source hash or referenced owner changes. See [refresh targets](../refresh-targets.md).
