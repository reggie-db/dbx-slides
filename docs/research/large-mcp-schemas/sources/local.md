---
source_id: local
title: 'Current slide exporter and measurements'
author_or_publisher: repository
source_type: observation
evidence_level: primary
independence_group: dbx-slides
url_or_path: 'packages/mcp/src/tools.ts; packages/schema/src/annotate.ts; packages/agent/src/generate/named.ts; packages/agent/src/generate/mcp.ts'
published_or_updated: '6c115065deb59d352fd039166845c2ade205e7e4'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Current slide exporter and measurements

## Score rationale

Primary owner evidence, inspected during this investigation and directly relevant to schema
size or client behavior. Current documentation is not an installed-version guarantee.

## Evidence and claim effects

- Executed `bun docs/research/large-mcp-schemas/measure.ts`, recorded in measurements.json. All 179 schema-owned tools are included, before runtime handler filtering.
- Current inputs use native Zod `reused: ref` and declare draft-07. Output conversion remains inline before a deliberately lossy property compactor; served output schemas and canonical full schemas are different contracts.
- All tools/list entries together occupy 1,348,553 bytes as a compact result object, excluding the JSON-RPC envelope. No individual entry or input exceeds 1,000,000 bytes. Largest entry is 156,951 bytes.
- All inputs: 2,272,011 bytes inline versus 871,115 with current references. A named-registry experiment preserving all global metadata yields 870,911 bytes, only 204 fewer.
- A native Zod override omitting only x-inspector yields 635,354 input bytes. deck_update_slide becomes 108,621 from 155,194 bytes. Canonical source metadata remains unchanged.
- annotate.ts explicitly stores editor metadata under x-inspector and also copies help to description. A targeted walk found 293 inspector annotations and 13,962 bytes of duplicated help strings in deck_update_slide.
- The full unserved output for deck_update_slide is 661,164 compact bytes and 1,970,919 pretty bytes. 62 full pretty output schemas exceed 1 MB. Largest full output is deck_fix: 805,732 compact / 2,671,340 pretty bytes.
- Generated mcp-tools.json already has one shared root definitions table: 1,310,965 compact bytes, 3,154,935 bytes on disk, 297 definitions. Each runtime tool instead needs its own reachable local definitions.
- Exact-equality scan of the current deck_update_slide JSON found no duplicate object subtree larger than 500 bytes. This does not rule out similar structures or duplication across tools.

## Limitations and follow-up

Deterministic current source measurement; not a deployed-release or final provider-request capture.
Recheck this source when the exporter, consumer or provider version changes.
