# Large MCP schemas

## Follow-up: original observation identified

The linked Lakespan chat measured complete HTTP action contracts, including both input and
output schemas, before commit 6c11506. Those compact responses really exceeded 1 MB:
slide.replace was 1,053,810 bytes and slide.update was 1,196,016 bytes. The same chat committed
native HTTP reference reuse on December 8, 2026 at 21:47:51 EST, before this investigation.
Current equivalents are 281,320 and 297,360 bytes. This was an earlier exporter revision and
a different surface from the MCP tool definitions measured below, not evidence that a
published package was outdated. [Original measurements and commit](sources/lakespan-chat.md).

## Answer

The current slide MCP exporter already deduplicates input schemas with local references.
None of its individual input schemas or tool definitions exceeds 1 MB in compact JSON.
The complete catalog exceeds 1 MB, and many unserved full output schemas exceed 1 MB when
pretty-printed. The linked chat used an earlier HTTP contract exporter, as established above. Confidence:
high for both this checkout and the recovered original HTTP response measurements. [Local evidence](sources/local.md).

Reference reuse and deferred tool discovery are supported approaches. Mastra preserves this
exporter's local references through hydration and standard JSON conversion. Pydantic emits
shared definitions, but some Pydantic AI provider paths inline them. Codex supports references
before its separate, potentially lossy large-schema compaction policy.
[Mastra](sources/mastra-client.md), [Pydantic](sources/pydantic-schema.md),
[Pydantic AI](sources/pydantic-transformer.md), [Codex](sources/codex-normalization.md).

## Current measurements

All numbers below are UTF-8 bytes of compact JSON, before the runtime handler filter. The
measurement includes all 179 tools defined by the action table, including tools an individual
server may not implement. The tools/list result excludes the JSON-RPC envelope.

| Measurement                                       |                 Bytes |
| ------------------------------------------------- | --------------------: |
| All tool definitions in one tools/list result     |             1,348,553 |
| Largest individual tool, deck_assist_accept       |               156,951 |
| All current input schemas                         |               871,115 |
| The same inputs with default inline reuse         |             2,272,011 |
| All served output schemas                         |               392,041 |
| All full output schemas before runtime compaction |            41,734,798 |
| Generated contract, compact / pretty file         | 1,310,965 / 3,154,935 |

| Input              | Inline repeated schemas | Current references | Without x-inspector |
| ------------------ | ----------------------: | -----------------: | ------------------: |
| deck_assist_accept |                 535,846 |            156,049 |             109,476 |
| deck_update_slide  |                 534,902 |            155,194 |             108,621 |
| deck_insert_slide  |                 392,641 |            138,529 |              93,499 |
| deck_replace_slide |                 392,572 |            138,470 |              93,440 |
| deck_insert_block  |                 268,600 |            111,870 |              71,807 |

References already save about 62% across inputs. Adding names from the existing
NAMED_SCHEMAS registry while preserving metadata saves only 204 bytes across all inputs,
from 871,115 to 870,911. Meaningful names may improve readability but are not a material
size optimization here. [Measurement results](measurements.json), [method](measure.ts).

There is an important distinction between full and served output schemas. For example,
deck_update_slide's full output is 661,164 compact bytes or 1,970,919 pretty bytes, while its
served output is 737 bytes. The existing output compactor deliberately weakens large
property schemas and removes unused definitions. Simply enabling output reference reuse
changes which properties cross its byte threshold, so it can increase served catalog size.
Do not toggle output reference reuse without redesigning and testing that policy.
[Exporter evidence](sources/local.md).

## Framework findings

### Mastra

Official guidance uses ToolSearchProcessor to expose search_tools and load_tool rather than
all schemas upfront. includeResolvedTools covers dynamically resolved MCP tools;
autoLoad false allows selective loading; injectCatalog permits direct loading by name.
The sibling dbx-tools implementation already uses these options.
[Tool search source](sources/mastra-search.md).

MCPClient supports caching listToolDefinitions and hydrating selected definitions with
toolFromDefinition without connecting until execution. Its documentation explicitly
supports local refs/defs and uses 2020-12 for schemas without a dialect marker. Preserve the
exporter's draft-07 marker, including its tuple semantics. Its documented limits of 128
nested subschema levels and 10,000 subschema nodes are separate from a byte budget.
[Client source](sources/mastra-client.md).

Installed @mastra/mcp 2.11.0, core 1.86.0 and schema-compat 1.4.1 retained byte-identical
input JSON for both the current and experimental schemas. Each accepted the canonical valid
input and rejected an unknown root field and an invalid nested slide kind. The experiment
serialized before hydration, preventing Zod's non-enumerable Standard Schema metadata from
bypassing the actual wire path. No server connected and no tool executed.
[Boundary results](mastra-measurements.json), [reproduction](measure-mastra.ts).

This verifies hydration and standard JSON conversion, not the final provider request.

### Pydantic and Pydantic AI

Pydantic core references reused submodels through $defs. models_json_schema can build one
shared top-level definitions collection. ref_template changes reference strings but does
not move definitions by itself. Field-level customizations may cause inlining instead.
[Generation source](sources/pydantic-schema.md).

Pydantic AI's ToolSearch with defer_loading=True provides progressive discovery. This
reduces how many tool schemas are included, not the size of an individual selected schema.
[Discovery source](sources/pydantic-search.md).

The model preparation transformer normally preserves definitions. A dedicated inlining
transformer exists for paths that cannot represent refs. Current upstream guards expansion
at 250,000 copied JSON values, not bytes or tokens, and recommends reducing repeated uses
of large definitions when expansion exceeds it. The Google OpenAPI-subset transformer
requires inlining, whereas the full JSON Schema representation is a distinct path.
[Transformer](sources/pydantic-transformer.md), [Google counterexample](sources/pydantic-google.md).
These are upstream findings, not tests of an installed Pydantic environment here.

### Codex

Current Codex documentation exposes mcp_servers.<id>.tool_input_schema_max_bytes, defaulting
to 5,000 bytes. The inspected source preserves refs and prunes unreachable definitions, then
applies increasingly lossy passes above the budget: remove descriptions, replace local refs
with empty schemas and drop definitions, collapse deep complex schemas, then prune
compositions. It is a best-effort target rather than a universal hard cap.
[Configuration](sources/codex-config.md), [normalization](sources/codex-normalization.md),
[compaction](sources/codex-compaction.md).

Codex also implements deferred discovery through tool_search. That limits exposure but does
not bypass schema preprocessing. The source finding is pinned to upstream commit
1495bf4deb108839adb96163a83bbcf5fa9a979d, not proof of the locally installed client's behavior.
[Discovery source](sources/codex-search.md).

OpenAI's Structured Outputs documentation supports reusable definitions and recursion, but
that API support is separate from Codex's preprocessing and its supported-schema subset.
[API source](sources/openai-definitions.md).

## Recommendations

1. Keep native input reference reuse and explicit draft-07. Do not add a second schema
   generator, bespoke deduplicator, opaque JSON argument, or relaxed canonical validator.
2. Keep deferred discovery and selected-schema loading. This addresses the complete catalog,
   which is currently over 1 MB even though individual inputs are below it.
3. If further reduction is needed, use Zod's public override at the MCP conversion boundary
   to omit only x-inspector. Preserve description, title, defaults, required keys, enums,
   patterns and all validation constraints. The experiment reduces total input bytes by
   27%, and deck_update_slide by 30%. The inspector extension is editor-only metadata and
   repeats help text already stored as description. Keep it on the canonical schemas and
   editor contracts. This is validation-preserving annotation removal, not byte-identical
   document compression. Its effect on model quality remains unmeasured.
4. Avoid claiming meaningful size savings from named refs alone. They add readability here,
   but the existing reuse already removes the large repeated structures. Do not use an
   incomplete metadata registry: its apparent savings include lost descriptions and UI data.
5. Test the actual final model adapter before changing a Codex budget or relying on provider
   token savings. Retain canonical server-side validation even if a client compacts schemas.
6. Before changing full output conversion, test wrapper-root reference resolution,
   transitive definition reachability, structuredContent validation and total tools/list
   bytes. The existing property-size compactor assumes a mostly inline representation.

The generated contract already shares definitions across tools. Runtime MCP tool schemas
should remain self-contained with local reachable definitions. A shared sibling tool's
schema or an arbitrary outer tools/list definitions property is not a reliable reference
root for a client that extracts a single schema. Do not substitute remote refs without
verified consumer resolver support.

## Open questions and promotion

- Resolved: the observed >1 MB values were pre-6c11506 complete HTTP action contracts,
  not individual MCP input schemas. See the follow-up above.
- Does the selected provider adapter preserve refs and the dialect, and what bytes/tokens
  does it actually send? No authenticated model request was captured in this investigation.
- Would omitting inspector annotations change model task success? Only schema validation
  examples, not agent-quality evaluations, were exercised.
- Is the locally installed Codex version aligned with the inspected upstream implementation?

No implementation decision, product specification or ADR was changed. Conclusions remain
in this research bundle because production changes were outside the request.
