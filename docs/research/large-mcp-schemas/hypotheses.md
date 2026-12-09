# Hypotheses

## H1: Runtime individual tool schemas remain over 1 MB after reference reuse

- Status: refuted for current checkout; unknown for the reported deployment.
- Supports if: a current compact input or tool definition exceeds 1,000,000 bytes.
- Refutes if: only the aggregate, pretty full outputs or a different release cross it.
- Evidence: [local measurements](sources/local.md), [results](measurements.json).
- Resolution: no current individual tool or input exceeds 1 MB; complete catalog does.

## H2: Repeated block and slide structures explain most avoidable schema size

- Status: mixed.
- Supports if: native reuse materially reduces size.
- Refutes if: remaining unique structures dominate after existing reference reuse.
- Evidence: [local measurements](sources/local.md), [Zod](sources/zod.md).
- Resolution: existing references save about 62% of inputs. Named refs add negligible savings
  when metadata is preserved. Editor annotations remain a measurable reduction opportunity.

## H3: All requested clients preserve local references through model preparation

- Status: refuted as a general statement.
- Supports if: each documented final preparation path preserves references.
- Refutes if: any provider transformer or client compactor expands or removes them.
- Evidence: [Mastra](sources/mastra-client.md), [Pydantic transformer](sources/pydantic-transformer.md),
  [Google path](sources/pydantic-google.md), [Codex](sources/codex-compaction.md).
- Resolution: Mastra hydration preserves serialized refs; some Pydantic AI paths inline them;
  Codex may discard refs and details above its size target. Final model requests remain untested.
