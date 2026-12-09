---
source_id: zod
title: 'Zod JSON Schema conversion'
author_or_publisher: Zod
source_type: documentation
evidence_level: primary
independence_group: Zod
url_or_path: 'https://zod.dev/json-schema'
published_or_updated: 'Installed Zod 4.6.1'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Zod JSON Schema conversion

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- reused: ref extracts repeated schema instances into local definitions rather than inlining them. Schema IDs in metadata also force extraction.
- metadata defaults to the global registry. Replacing it with an empty or incomplete registry drops descriptions, titles and other annotations, so reductions measured that way are not reference-only savings.
- override is the public hook for editing each converted JSON Schema node. It can remove the inspector extension without maintaining another schema generator.
- The research measurement uses existing NAMED_SCHEMAS with temporary global metadata IDs and restores the original metadata in finally. It does not propose mutating a shared registry per request.

## Limitations and follow-up

Public API guidance plus installed type declarations; client/provider conversion can still alter the result.
Recheck this source when the exporter, consumer or provider version changes.
