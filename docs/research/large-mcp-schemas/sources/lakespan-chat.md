---
source_id: lakespan-chat
title: Lakespan HTTP action contract measurements and subsequent fix
author_or_publisher: Repository and Kanna transcript
source_type: observation
evidence_level: primary
independence_group: dbx-slides
url_or_path: 'Kanna chat 89f55ca6-420c-4c79-90eb-ffa7bee066c5, entries 2442-2509'
published_or_updated: '2026-12-08'
accessed: 2026-12-08
credibility_score: 5
recency_score: 5
relevance_score: 5
---

# Lakespan HTTP action contract measurements and subsequent fix

## Score rationale

The original chat contains the exact curl commands, captured file sizes and subsequent
commit. Original response files remain available and were compared with current owner output.

## Evidence

- The chat is titled AITR and Lakespan Integration. Entry 2442 fetched the HTTP action contract
  for slide.replace through the Lakespan sidecar proxy, not the native MCP tools/list endpoint.
- Entry 2449 records 1,053,810 bytes for the complete slide.replace contract.
- Entry 2455 records 1,196,016 bytes for slide.update. The report at entry 2457 on
  December 8, 2026 at 21:44:26 EST described some slide-action schemas as exceeding 1 MB.
- The responses contain both input and output schemas plus action metadata. Their compact
  sizes equal the saved file sizes; this was not pretty-print inflation.
- Commit 6c115065deb59d352fd039166845c2ade205e7e4 at 21:47:51 EST the same day adds
  reused: ref to packages/agent/src/http/dispatch.ts schemaOf, affecting input and output.
  The same commit adds an HTTP action contract regression test.
- Original saved files were compared with describeAction(ACTIONS[id], true):

| Action        | Before, complete contract | Current complete contract | Old input | Old output | Current input | Current output |
| ------------- | ------------------------: | ------------------------: | --------: | ---------: | ------------: | -------------: |
| slide.replace |                 1,053,810 |                   281,320 |   392,420 |    660,810 |       131,330 |        149,410 |
| slide.update  |                 1,196,016 |                   297,360 |   534,624 |    660,810 |       147,368 |        149,410 |
| block.set     |                   661,882 |                   150,534 |       555 |    660,810 |           607 |        149,410 |

All sizes are compact JSON UTF-8 bytes. The old files are
/tmp/lakespan-slide-replace-contract.json, /tmp/lakespan-slide.update-contract.json and
/tmp/lakespan-block.set-contract.json.

## Claim effects and limitations

This resolves the previously unknown origin of the user's observation. It was an earlier
HTTP contract exporter revision, and that chat committed its fix before this investigation
started. It does not establish that a published package was stale, or that an individual MCP
input exceeded 1 MB. Final provider conversion remains outside the verified boundary.
