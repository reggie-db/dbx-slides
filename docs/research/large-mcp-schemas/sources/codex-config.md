---
source_id: codex-config
title: 'Codex MCP schema size configuration'
author_or_publisher: OpenAI
source_type: documentation
evidence_level: primary
independence_group: OpenAI
url_or_path: 'https://developers.openai.com/codex/config-reference/'
published_or_updated: 'Current documentation'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Codex MCP schema size configuration

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- mcp_servers.<id>.tool_input_schema_max_bytes is a positive UTF-8 byte budget for ordinary MCP input schema compaction; documented default is 5,000 bytes.
- An explicit value is also used when Code Mode renders input types.
- This is a client-side policy, not an MCP protocol maximum. Increasing it does not reduce schema size and is not evidence every validation keyword reaches the model.

## Limitations and follow-up

Current docs; effective behavior depends on client version and exposure path. No local Codex configuration was changed.
Recheck this source when the exporter, consumer or provider version changes.
