---
name: dbx-slides-authoring
description: Create or revise editable dbx-slides decks through native MCP actions. Use for selecting the correct deck, reusing templates and brands, batching reads, sequencing revisioned writes and verifying the delivered result without browser automation.
---

# dbx-slides authoring

Use the connected server's discovered tools and schemas. The host may prefix tool names;
examples use native names, not a host-specific alias.

## Plan and select

1. Discover the required native tools together. Use `dbx-slides-api` for action contracts.
2. Resolve the requested deck before writing. For a new deck, keep the id returned by
   `deck_create`; creation does not retarget the MCP session.
3. When supported by the discovered schema, pass that id as `targetDeck` on every subsequent
   deck-specific call. Confirm it with `deck_get_info({ targetDeck })` before the first write.
   Never stage content in an unrelated default deck or invent targeting fields on older servers.
4. Discover compatible templates/components before recreating geometry. Preserve the target's
   theme and brand unless a change was requested. If the host offers saved-brand lookup,
   reuse an approved compatible package before requesting generation. Selection is not application.
5. Use `dbx-slides-create` for native structure, `dbx-slides-presentation-design` for composition,
   and `dbx-slides-business-value` for objective, outcome, evidence and decision components.
6. For rebuild, redesign, or make-it-beautiful requests, read all three selected entrypoints
   before writing. Establish the source story and identity first, choose a small set of compatible
   native component families, then render and revise the actual deck. Validation is the final gate,
   not a substitute for visual review.

## Edit the actual target

- Read the intended slide and current `baseRevision`. Make the smallest supported typed change.
- Revise existing slides in place. Do not delete, trash, recreate or restore a deck to change
  its content. Reserve version restore for an explicitly requested rollback.
- Batch independent reads only. Combine related same-slide mutations in one `deck_update_slide`
  call, await it, then carry the returned revision into the next write, even on another slide.
- Keep required fields, stable ids and unrelated `ext` data from the fetched document.
  Do not set a required field to `null` to hide it. Use supported appearance controls instead.
- A validation failure leaves the revision unchanged. Repair the original target; on a stale
  revision, reread and reconcile instead of restoring an older deck.
- Keep approved facts separate from proposed outcomes. Preserve text, charts and diagrams
  as editable native objects rather than screenshots or HTML substitutes.

Read [references/workflow.md](references/workflow.md) for targeting and recovery details, and
[references/batching.md](references/batching.md) for read/write barriers and a mutation example.
These workflows use MCP or HTTP; opening the editor is not required for authoring.

## Completion

Finish all writes before checking the same target deck and final revision. Use
`dbx-slides-verify` for validation, lint, render review and any requested export.
Report programmatic checks, visual review and user approval separately. An unavailable
capability or pending visual review remains explicit; a successful write is not final verification.
