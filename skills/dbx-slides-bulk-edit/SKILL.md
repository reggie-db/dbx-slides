---
name: dbx-slides-bulk-edit
description: Change many slides of an existing presentation at once. Use to add a section of several slides, combine or split decks, reorder sections, or apply one change such as a new figure, name, layout or look across a deck.
---

# Edit decks in bulk

Read once, plan every change, write it natively in one program, then check. Leave the rest as it is.
Follow `dbx-slides-authoring` for targeting and revisions. Read [references/recipes.md](references/recipes.md) for the program of each job below.

## Read first

1. Find the deck with `deck_list`, confirm it with `deck_get_info`, and pass its id as `targetDeck`
   on every call. Note its sections, slide order, brand and revision.
2. Read and render the slides next to the change and two typical content slides. Their margins, type
   sizes, colored panels, photos, footer and numbering are the style for anything new.
3. List the facts the deck already states. New slides must agree with them.
4. Save a version with `deck_version_save` before changing more than three slides.

## Choose the job

| Request                           | Do                                                               |
| --------------------------------- | ---------------------------------------------------------------- |
| Add a section of new slides       | Add the section with `deck_set_sections`, then insert its slides |
| Bring slides in from another deck | `deck_import_slides`: one write, images included                 |
| Combine whole decks               | Copy the main deck, then import each other deck as a section     |
| Split a deck                      | `deck_copy` with the `slideIds` to keep                          |
| Reorder or rename sections        | One `deck_set_sections` with the complete list                   |
| Change a figure, name or phrase   | Edit each slide that states it, notes and charts included        |
| Restyle slides                    | One function over the slides, `deck_replace_slide` for each      |

Plan new slides with `dbx-slides-whole-deck`, but match this deck's style where the two differ: text
no smaller than its body text, and its colored and photo slides at the same rate, never a plain run.

## Write safely

- One write at a time per deck. Use the returned revision as the next `baseRevision`.
- `deck_set_sections` replaces the whole list. Start from the current sections, keep every slide id
  exactly once, and compare the count before and after.
- Imported slides take the target's theme and brand. Correct fixed colors and footers.
- Keep slides native. Edit in place and keep ids, notes and unrelated fields. Removing slides,
  replacing text everywhere and applying a layout can lose content: do those only when asked.
- Catch each slide's error so the rest land. After a stale revision, reread and do what is left.

## Completion

Update what depends on the change: agenda, section numbers, and page totals typed on every slide.
Compare with the first read: untouched slides are identical and every slide is still in a section.
Render the changed slides and one neighbor on each side, and check they look like one deck. Then
run the check in the recipes and `dbx-slides-verify`. Report slides added, changed and left alone.
