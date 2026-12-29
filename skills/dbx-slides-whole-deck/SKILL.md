---
name: dbx-slides-whole-deck
description: Build a complete new presentation in one pass, with every slide planned first, written by one program and sized for a room. Use when asked for a new deck of several slides, not for editing a few slides of an existing one.
---

# Build a whole deck

Plan everything, write every slide with one program, look once, fix once. Working slide by slide
is slow and makes slides that do not belong together. Follow `dbx-slides-authoring` for targeting,
brand assets and revisions, and `dbx-slides-presentation-design` for composition.

## Plan before the first write

1. Write a fact list: every number, name, date and unit the deck uses, once. Derive totals from it.
   Every slide takes its figures from this list, so no two slides disagree.
2. For each slide write the one thing the audience should remember, then choose the component in
   the `dbx-slides-business-value` catalog that shows it. Use each component once where you can.
3. Choose three or four slides to carry color: the cover, the main claim, a quote, the decision.
   Give those a full background and very little text. Keep the evidence slides on the plain ground.

## Write for people

- Say what happens to a person or a store, with a time, an amount or a name. "My phone tells me
  which shelf to use" is better than "A clear pickup cue completes the handoff".
- Headlines are short and plain, about 45 characters. Do not write slogans, jokes or contrast pairs.
- Rewrite every fixed label of a component for the subject. Remove kickers and source lines that
  add nothing. Never leave a sample label such as "Compute" or "Sources".

## Size it for the room

Read [references/build.md](references/build.md) for the type scale, margins and a helper that
fits catalog components to them. Components are drawn small so they suit any theme; use the
helper on each one. It sizes text to its box, so short copy gets large type: cut words until the
body reads at 26 or more. The most important figure on a slide is at least twice the body size.

## Build in one program

Load the chosen native slide JSON, fill it, fit it, add the footer and insert every slide in one
loop, carrying the returned revision into the next write as `baseRevision` and passing `targetDeck`.
Catch each slide's error so the rest still land, then remove unused template slides.
Everything stays native and editable: text, tables, charts and shapes, never a picture of a slide.

## Completion

Render all slides once in the deck's appearance and look at them as a set. Fix clipped text,
overlaps, wrong figures and empty areas in one more program, and render only the changed slides.
Finish with `dbx-slides-verify`. A deck is done when it validates, no slide keeps a `{{slot}}`,
and the figures agree on every slide.
