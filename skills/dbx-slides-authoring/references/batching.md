# Batching reads and sequencing writes

Use the host's tool discovery to load the required tools together. Tool prefixes and tool-loading
APIs belong to the host; use the actual discovered names rather than a copied host tool catalog.

## Independent reads

Deck listing, template discovery and approved saved-brand summaries can be independent.
Known slides on one confirmed stable target can also be read together.
Do not read a new deck until creation has returned its id. Include the explicit `targetDeck`
on every deck-specific call when its discovered schema supports that field.

Read-only calls do not establish a transaction snapshot. Before a write, use the current deck
revision and reconcile any intervening edits.

## One commit at a time per deck

Related same-slide mutations can share one native `deck_update_slide` call. Finish that write
before writing another slide: the revision belongs to the deck, not each slide.
The following example uses native tool names as illustrative callable bindings.
Use the current discovered schema for exact inputs and outputs:

```ts
const first = await deck_update_slide({
  targetDeck,
  slideId: 'architecture',
  baseRevision: currentRevision,
  mutations: [
    { op: 'slide.set', slideId: 'architecture', path: '/title', value: 'Architecture' },
    { op: 'slide.set', slideId: 'architecture', path: '/notes', value: 'Approved design' },
  ],
});
const second = await deck_update_slide({
  targetDeck,
  slideId: 'outcomes',
  baseRevision: first.revision,
  mutations: [{ op: 'slide.set', slideId: 'outcomes', path: '/title', value: 'Outcomes' }],
});
```

Do not parallelize writes to the same deck or combine restore with validation. A lease does
not make stale `baseRevision` values safe. Do not share mutable target selection across calls.

## Final verification barrier

Confirm target, read revision, commit one supported mutation batch, carry its returned revision,
finish all writes, then verify the final target.

Validation and lint can run together only after the last write has completed and while no writer
is changing that deck. Each check must include the same explicit target. Review the final
renders and requested exports afterward. If another author advances the revision during checks,
reconcile the change and verify the resulting final revision rather than combining evidence
from different revisions.
