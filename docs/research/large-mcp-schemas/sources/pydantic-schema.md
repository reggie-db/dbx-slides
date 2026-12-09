---
source_id: pydantic-schema
title: 'Pydantic JSON Schema generation'
author_or_publisher: Pydantic
source_type: documentation
evidence_level: primary
independence_group: Pydantic
url_or_path: 'https://docs.pydantic.dev/latest/concepts/json_schema.md'
published_or_updated: 'Current documentation'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Pydantic JSON Schema generation

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- Submodels are placed under $defs and referenced. models_json_schema builds one top-level definitions collection for several models.
- ref_template changes the reference string; definitions remain under $defs. A reference prefix alone does not relocate definitions or supply an external resolver.
- Field-level customizations can cause submodels to be included recursively instead of referenced. The documentation explicitly identifies title, description and default changes as cases.
- This supports shared-model ownership and local reference reuse, rather than duplicating complete models in each field.

## Limitations and follow-up

Pydantic core generation guidance. Pydantic AI provider transformations are a separate boundary. Retrieved through official markdown endpoint, which redirects to pydantic.dev.
Recheck this source when the exporter, consumer or provider version changes.
