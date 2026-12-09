---
source_id: pydantic-search
title: 'Pydantic AI Tool Search'
author_or_publisher: Pydantic
source_type: documentation
evidence_level: primary
independence_group: Pydantic
url_or_path: 'https://pydantic.dev/docs/ai/capabilities/tool-search/index.md'
published_or_updated: 'Current documentation'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Pydantic AI Tool Search

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- Tools marked defer_loading=True are discovered on demand by the ToolSearch capability, reducing schemas sent before they are needed.
- Current documentation describes native server-side search for supported Anthropic and OpenAI Responses paths, and a local search_tools fallback elsewhere.
- This is a tool-catalog/context strategy, not compression of one large selected schema.

## Limitations and follow-up

Current upstream capability documentation; not proof the same API is installed in any project here.
Recheck this source when the exporter, consumer or provider version changes.
