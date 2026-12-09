---
source_id: codex-search
title: 'Codex deferred tool discovery'
author_or_publisher: OpenAI
source_type: source-code
evidence_level: primary
independence_group: OpenAI
url_or_path: 'https://github.com/openai/codex/blob/1495bf4deb108839adb96163a83bbcf5fa9a979d/codex-rs/core/src/tools/handlers/tool_search_spec.rs'
published_or_updated: 'Commit 1495bf4deb108839adb96163a83bbcf5fa9a979d'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Codex deferred tool discovery

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- The native tool_search tool searches deferred tool metadata and exposes matching tools for the next model call.
- This supports progressive discovery rather than providing every schema upfront. It does not itself prove a selected schema survives normalization or compaction unchanged.

## Limitations and follow-up

Implementation mechanism, not a blanket recommendation or guarantee across all Codex versions.
Recheck this source when the exporter, consumer or provider version changes.
