---
source_id: codex-normalization
title: 'Codex normalization and local definitions'
author_or_publisher: OpenAI
source_type: source-code
evidence_level: primary
independence_group: OpenAI
url_or_path: 'https://github.com/openai/codex/blob/1495bf4deb108839adb96163a83bbcf5fa9a979d/codex-rs/tools/src/json_schema.rs'
published_or_updated: 'Commit 1495bf4deb108839adb96163a83bbcf5fa9a979d'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Codex normalization and local definitions

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- Sanitization preserves local refs and reachable definitions before applying size compaction. Unreachable root definitions are pruned transitively.
- parse_external_tool_input_schema uses an explicit budget when configured, otherwise the default.
- Reference support in the normalization layer does not guarantee large references survive later compaction. The normalized schema is a supported subset, not the complete original JSON Schema.

## Limitations and follow-up

Source-level interpretation tied to the pinned commit; independent evidence group remains OpenAI.
Recheck this source when the exporter, consumer or provider version changes.
