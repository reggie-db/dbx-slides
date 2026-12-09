---
source_id: mastra-search
title: 'Mastra ToolSearchProcessor'
author_or_publisher: Mastra
source_type: documentation
evidence_level: primary
independence_group: Mastra
url_or_path: 'https://mastra.ai/reference/processors/tool-search-processor.md'
published_or_updated: 'Current documentation'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Mastra ToolSearchProcessor

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- ToolSearchProcessor withholds tool schemas until discovery/loading through search_tools and load_tool.
- includeResolvedTools includes request-resolved MCP tools. autoLoad false separates search from loading selected schemas; injectCatalog supports known-name loading.
- Documentation cautions that autoLoad true activates every search match, so topK should remain conservative.
- The current sibling dbx-tools appkit-mastra agents.ts around 1098 already uses includeResolvedTools, injectCatalog and autoLoad false.

## Limitations and follow-up

Reduces the number of schemas visible to the model; does not shrink a selected tool or eliminate initial MCP catalog discovery.
Recheck this source when the exporter, consumer or provider version changes.
