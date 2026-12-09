---
source_id: pydantic-transformer
title: 'Pydantic AI schema transformation and expansion guard'
author_or_publisher: Pydantic
source_type: source-code
evidence_level: primary
independence_group: Pydantic
url_or_path: 'https://github.com/pydantic/pydantic-ai/blob/994c8483768e992edb5ff21d27cec7c960335ae5/pydantic_ai_slim/pydantic_ai/_json_schema.py'
published_or_updated: 'Commit 994c8483768e992edb5ff21d27cec7c960335ae5'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Pydantic AI schema transformation and expansion guard

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- JsonSchemaTransformer applies during prepare_request, with prefer_inlined_defs defaulting to false, preserving references where possible.
- InlineDefsJsonSchemaTransformer explicitly inlines definitions for consumers that require it.
- MAX_INLINED_SCHEMA_VALUES is 250,000 copied JSON values. The guard counts values, not bytes or tokens, and stops excessive expansion.
- InlinedSchemaTooLargeError recommends reducing how often large definitions are referenced. References alone therefore cannot prevent excessive size for an inlining consumer.

## Limitations and follow-up

Upstream source observation, not installed/runtime validation here. Raw source fetched at main was compared byte-for-byte with this pinned commit.
Recheck this source when the exporter, consumer or provider version changes.
