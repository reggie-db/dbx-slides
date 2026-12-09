---
source_id: mastra-client
title: 'Mastra MCPClient documentation and installed conversion'
author_or_publisher: Mastra
source_type: documentation
evidence_level: primary
independence_group: Mastra
url_or_path: 'https://mastra.ai/reference/tools/mcp-client.md'
published_or_updated: 'Installed @mastra/mcp 2.11.0; @mastra/core 1.86.0; @mastra/schema-compat 1.4.1'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Mastra MCPClient documentation and installed conversion

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- listToolDefinitions provides serializable discovery data for caching. toolFromDefinition hydrates selected definitions lazily; it connects on execution, not hydration.
- Documentation supports local refs, defs, compositions and boolean subschemas. Missing dialect defaults to 2020-12. Validation limits are 128 nested subschema levels and 10,000 subschema nodes, not a 1 MB byte limit.
- Installed MCP dist/index.js: convertInputSchema at 17344; serializable definitions at 17365; cached hydration at 17397; JsonSchemaWrapper conversion around 8571. These retain serialized references.
- The experiment JSON-round-tripped the schemas before toolFromDefinition, then called standardSchemaToJSONSchema from @mastra/core/schema. Current input stayed byte-identical at 155,194 bytes with vendor json-schema. Named, metadata-preserving input stayed byte-identical at 155,135 bytes.
- Both variants accepted a valid slide.replace mutation, rejected an extra root property and rejected an invalid nested slide kind. No MCP operation was executed. See mastra-measurements.json.
- A direct Zod JSON export carries non-enumerable ~standard metadata. Passing it without serialization bypasses the wire-equivalent path and can produce misleading conversion results.

## Limitations and follow-up

Verified hydration and standard JSON conversion, not the selected model adapter request. Installed source is in sibling dbx-tools/packages/js/node/appkit-mastra/node_modules/@mastra/mcp/dist/index.js.
Recheck this source when the exporter, consumer or provider version changes.

The retained measure-mastra.ts also tests the MCP-only x-inspector projection. It stays
byte-identical through hydration/conversion at 108,621 bytes and passes the same three
representative validation checks. This is not exhaustive semantic equivalence or an
agent-quality evaluation.
