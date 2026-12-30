---
name: dbx-slides-whole-deck
description: Build a complete new presentation in one pass, with every slide planned first, written by one program and sized for a room. Use when asked for a new deck of several slides, not for editing a few slides of an existing one.
---

# Build a whole deck

Plan everything, write every slide with one program, look once, fix once.
Follow `dbx-slides-authoring` and `dbx-slides-presentation-design`.

## Plan before the first write

1. Write a fact list: every number, name, date and unit the deck uses, once. Derive totals from it.
   Every slide takes its figures from this list, so no two slides disagree.
2. Read the deck template descriptions and the `dbx-slides-business-value` editorial index, recipes and
   catalog. List the exact source file for each slide. The three six-slide starters are built from
   editorial layouts; use one when its story fits and add or replace slides from the index.
3. Up to ten slides, include a color statement or roadmap, a hero figure or share breakdown, a native
   chart or waterfall, and a comparison or map, as far as the facts support them. In longer decks open
   each part with a color or picture slide and use ten or more layouts before repeating one.

## Write for people

- Say what happens to a person or a store, with a time, an amount or a name. "My phone tells me
  which shelf to use" is better than "A clear pickup cue completes the handoff".
- Headlines are plain, about 45 characters: no slogans, jokes or contrast pairs.
- Rewrite each kept label for the subject. Preserve meaningful section labels and proof lines. Remove
  only labels that duplicate the headline. Never leave a sample input in place.

## Size it for the room

Editorial layouts are already sized for a room. Fill them, recompute what shows data and keep the
rest. Shorten copy that does not fit before you reduce type.
Set the kit's `/footer/text` to an empty string: kit footer text is unreadable on color fields.
Catalog components are drawn small: use the `fit` helper in [references/build.md](references/build.md).

## Build in one program

In the write program parse each selected resource's `contents[0].text` as native slide JSON. Fill its
required pointers and recompute data geometry. Use the original section and brand kit; do not retype
the layout from the card. Add one quiet recurring footer where useful. Edit starter slides in place,
then insert missing skill layouts in the planned order. Carry `baseRevision` and `targetDeck` through
every write. On validation failure, repair only that source object and continue. Remove unused starters.
Everything stays native and editable: text, tables, charts and shapes, never a picture of a slide.

## Completion

Render all slides once in the deck's appearance and look at them as a set. Fix clipped text,
overlaps, wrong figures and empty areas in one more program, then render the changed slides.
Finish with `dbx-slides-verify`: valid, no `{{slot}}` left, figures agree.
