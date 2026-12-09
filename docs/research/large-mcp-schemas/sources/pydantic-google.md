---
source_id: pydantic-google
title: 'Pydantic AI Google schema transformers'
author_or_publisher: Pydantic
source_type: source-code
evidence_level: primary
independence_group: Pydantic
url_or_path: 'https://github.com/pydantic/pydantic-ai/blob/994c8483768e992edb5ff21d27cec7c960335ae5/pydantic_ai_slim/pydantic_ai/profiles/google.py'
published_or_updated: 'Commit 994c8483768e992edb5ff21d27cec7c960335ae5'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Pydantic AI Google schema transformers

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- GoogleJsonSchemaTransformer and GoogleOpenAPISchemaTransformer are separate paths.
- The OpenAPI-subset transformer enables definition inlining because that representation cannot express refs/defs. A recursive reference remaining afterward raises an error.
- Source comments distinguish full parametersJsonSchema from the legacy/OpenAPI-subset parameters representation. Avoid generalizing this restriction to every Gemini request.

## Limitations and follow-up

Provider-path counterexample, not a recommendation to inline all schemas. Pinned source matched retrieved main byte-for-byte.
Recheck this source when the exporter, consumer or provider version changes.
