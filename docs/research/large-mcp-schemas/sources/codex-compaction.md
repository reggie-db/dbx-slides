---
source_id: codex-compaction
title: 'Codex large schema compaction'
author_or_publisher: OpenAI
source_type: source-code
evidence_level: primary
independence_group: OpenAI
url_or_path: 'https://github.com/openai/codex/blob/1495bf4deb108839adb96163a83bbcf5fa9a979d/codex-rs/tools/src/json_schema/compaction.rs'
published_or_updated: 'Commit 1495bf4deb108839adb96163a83bbcf5fa9a979d'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Codex large schema compaction

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- Default compact schema target is 5,000 serialized UTF-8 bytes, with increasingly lossy passes rather than a guaranteed hard cap.
- Passes remove descriptions, replace local definition refs with empty schemas and drop definitions, collapse complex schemas at depth three, then prune compositions as needed.
- This trades model-visible detail for size. It is not a lossless deduplication pattern to copy into canonical MCP input schemas.

## Limitations and follow-up

Source inspection, not an execution of this Rust client. The actual installed Codex version was not identified.
Recheck this source when the exporter, consumer or provider version changes.
