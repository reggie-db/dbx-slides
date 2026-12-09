---
source_id: openai-definitions
title: 'OpenAI Structured Outputs schema support'
author_or_publisher: OpenAI
source_type: documentation
evidence_level: primary
independence_group: OpenAI
url_or_path: 'https://developers.openai.com/api/docs/guides/structured-outputs'
published_or_updated: 'Current documentation'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# OpenAI Structured Outputs schema support

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- The supported schema guidance explicitly permits reusable definitions and recursive schemas.
- It also documents independent limits, including total properties and nesting. Acceptance of refs is not acceptance of every JSON Schema keyword or arbitrarily complex schemas.
- This establishes model API support in the documented Structured Outputs surface, separately from Codex MCP preprocessing.

## Limitations and follow-up

Do not assume Structured Outputs restrictions are identical to every non-strict tool-calling request or every provider.
Recheck this source when the exporter, consumer or provider version changes.
