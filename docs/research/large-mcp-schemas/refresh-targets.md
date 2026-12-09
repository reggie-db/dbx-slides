# Refresh targets

| Target                                    | Volatility | Last verified | Trigger                                                 | Exact source or command                                                                                                      |
| ----------------------------------------- | ---------- | ------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Exported size and annotation projection   | Medium     | 2026-12-08    | Schema/exporter changes                                 | bun docs/research/large-mcp-schemas/measure.ts                                                                               |
| Mastra hydration and validation           | High       | 2026-12-08    | Mastra or Zod upgrade                                   | bun docs/research/large-mcp-schemas/measure-mastra.ts                                                                        |
| Final model request                       | High       | Not verified  | Before claiming token savings or changing client budget | Capture selected provider request after its native prepare/adapter path; compare dialect, refs, schema bytes and token usage |
| Pydantic core reference generation        | Medium     | 2026-12-08    | Pydantic upgrade                                        | sources/pydantic-schema.md                                                                                                   |
| Pydantic AI inlining and expansion guard  | High       | 2026-12-08    | Provider/profile upgrade                                | sources/pydantic-transformer.md and sources/pydantic-google.md                                                               |
| Codex normalization, budget and discovery | High       | 2026-12-08    | Client upgrade or policy change                         | sources/codex-config.md, sources/codex-normalization.md, sources/codex-compaction.md, sources/codex-search.md                |
| API schema support                        | Medium     | 2026-12-08    | Provider/API model change                               | sources/openai-definitions.md                                                                                                |

All changes affect the synthesis and recommendations. No production spec or ADR depends on
this research yet.
