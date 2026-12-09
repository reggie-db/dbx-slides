# Counter-evidence pass

## Leading conclusion tested

Adding reference names should fix >1 MB individual schemas without losing information.

| Test or search                                                           | Finding                                                                               | Effect                                                                    |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Measure actual exporter rather than generated pretty JSON                | Largest individual tool is 156,951 bytes; aggregate is 1,348,553                      | Original size claim not reproduced at current wire-equivalent boundary    |
| Compare inline and current refs                                          | Inputs fall from 2,272,011 to 871,115 bytes                                           | Confirms duplication existed and current owner already handles much of it |
| Name existing canonical schemas in an isolated metadata registry         | Apparent large reduction also loses descriptions and inspector annotations            | Rejected as a lossless reference-only result                              |
| Repeat with global metadata preserved and restored                       | Only 204 bytes saved across all inputs                                                | Refutes material named-reference opportunity under current metadata       |
| Count exact repeated object subtrees over 500 bytes in deck_update_slide | None found after reuse                                                                | Does not support another large mechanical structural deduplicator         |
| Isolate x-inspector omission                                             | 108,621 versus 155,194 bytes for deck_update_slide                                    | Supports targeted annotation projection, not constraint weakening         |
| Pass a raw Zod-produced JSON Schema directly to Mastra                   | Non-enumerable Standard Schema metadata can take a different path                     | Experiments must JSON-round-trip to reproduce MCP serialization           |
| Hydrate serialized current and projected definitions                     | Byte-identical JSON conversion; valid accepted, unknown root and nested kind rejected | Supports compatibility at hydration boundary only                         |
| Inspect Pydantic AI provider paths                                       | OpenAPI-subset Google path inlines definitions; full JSON Schema path differs         | Refutes universal provider reference preservation                         |
| Inspect Codex current size policy                                        | Lossy passes can remove refs and nested detail                                        | Refutes inference that client ref support guarantees model-visible detail |
| Enable refs experimentally on full output conversion                     | Changes property-size compaction behavior and can enlarge served schemas              | Requires output-policy integration, not a flag-only change                |

## Remaining alternatives

Follow-up resolved the original size observation: the linked chat measured complete compact
HTTP action contracts before commit 6c11506. The saved response files reproduce its numbers.
That chat added native reference reuse to the HTTP exporter before this investigation began.
This does not establish a model failure cause or the final provider request size.
[Original evidence](sources/lakespan-chat.md).
