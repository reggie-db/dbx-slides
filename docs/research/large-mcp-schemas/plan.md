---
topic: large-mcp-schemas
created: 2026-12-08
status: settled
freshness_window: current installed versions and official source checked on 2026-12-08
---

# Research Plan: large-mcp-schemas

## Question

Are slide MCP schemas larger than 1 MB because of duplication, and what do Mastra,
Pydantic and Codex support or recommend for reducing schema size?

## Decision or Deliverable

Measure canonical exports and live-equivalent tool definitions separately. Recommend
owner-correct, lossless changes and identify compatibility tests before implementation.

## Scope

- Included: Zod conversion, shared definitions, MCP discovery, Mastra hydration,
  Pydantic JSON Schema and Pydantic AI, Codex tool discovery and schema handling.
- Excluded: production changes, builds, deployments, dependency changes and deck writes.
- Definitions: size means UTF-8 bytes of compact JSON unless explicitly labelled.
  MCP wire size, hydrated model schema size and tool result size are separate measurements.
- Time horizon: current checkout and installed dependencies, official sources accessed today.

## Prior Knowledge

- Existing artifacts: runtime MCP exporter and generated named contracts; prior native
  schema hydration incident recorded draft-07 preservation and input reference reuse.
- Assumptions to verify: references are already enabled; one exported tool remains over
  1 MB; consumers may expand references before sending schemas to a model.

## Source Strategy

| Need        | Preferred primary source                  | Independent secondary source | Fallback                   |
| ----------- | ----------------------------------------- | ---------------------------- | -------------------------- |
| Local sizes | Executed current exporter                 | Existing regression tests    | Static generated contracts |
| Mastra      | Official docs and installed source        | Native wire-path experiment  | Upstream repository        |
| Pydantic    | Official JSON Schema and Pydantic AI docs | Official implementation      | Official examples          |
| Codex       | OpenAI docs and openai/codex source       | Official API schema docs     | Explicit evidence gap      |

## Freshness Model

- Expected change rate: high for agent tool discovery; medium for schema conversion.
- Freshness window: recheck on dependency or client upgrade.
- Reason: MCP acceptance and model-facing conversion differ by client and version.

## Budget and Stopping Conditions

- Time or source budget: one bounded investigation per framework, approximately twelve
  authoritative sources plus targeted installed-source and schema experiments.
- Stop when: largest schemas are measured, repeated structures are identified, and each
  requested framework has a supported option or an explicit evidence gap.
- Completion criteria: source notes, reproducible measurements, counter-evidence,
  recommendations and unresolved provider-path questions are recorded.

## Promotion Targets

- Specifications: none; this investigation does not change product behavior.
- ADRs: none until an implementation decision is accepted.
- Documentation: this research bundle and its catalog entry.
- Skills: none.
