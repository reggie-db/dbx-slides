---
topic: large-mcp-schemas
status: settled
updated: 2026-12-08
---

# Large MCP schemas

## Question

Are slide MCP schemas larger than 1 MB because of duplication, and what do Mastra,
Pydantic and Codex support for reducing them?

## Current answer

Current individual runtime tool definitions are below 157 KB; the complete catalog is
1.35 MB, and many full, unserved output schemas exceed 1 MB when pretty-printed. Inputs
already use references; selective loading and omitting editor-only inspector annotations
are more useful next steps than merely adding reference names. Confidence is high for
this checkout. The linked chat measured earlier HTTP contracts, fixed in commit 6c11506;
the final provider request remains unverified.

## Pages

- [Original Lakespan observation and fix](sources/lakespan-chat.md)
- [Synthesis and recommendations](synthesis.md)
- [Plan](plan.md)
- [Hypotheses](hypotheses.md)
- [Evidence matrix](evidence-matrix.md)
- [Counter-evidence](counter-evidence.md)
- [Refresh targets](refresh-targets.md)
- [Log](log.md)
- [Measurements](measurements.json) and [reproduction](measure.ts)
- [Mastra boundary results](mastra-measurements.json) and [reproduction](measure-mastra.ts)

## Informs

A possible MCP-only metadata projection. No runtime changes were implemented.
