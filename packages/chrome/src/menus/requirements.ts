/**
 * The menu rows a host without a handler for an action cannot run. A row whose effect is the
 * action is one of them; so is a row that opens a dialog whose only work is the action, listed
 * below. `EditorShell` hides the result through `MenuContext.hiddenItems`, so the menus, the
 * toolbar controls that name a row, Search the menus and the keyboard chords follow.
 */
import type { ActionId } from '@turboslide/schema/actions';

import { allItems } from './model.ts';

/** Dialog rows and the actions their dialog cannot work without. */
export const DIALOG_REQUIREMENTS: Readonly<Record<string, readonly ActionId[]>> = {
  'file.importSlides': ['slide.import'],
  'insert.image.byUrl': ['asset.add'],
  'insert.image.logo': ['logo.insert'],
  'tools.tailor': ['asset.add'],
  'tools.notificationSettings': ['notification.settings'],
  'title.share': ['share.get'],
  'file.share.withOthers': ['share.get'],
  'file.share.publish': ['deck.publish'],
  'extensions.embedInSite': ['deck.publish'],
  'title.account.changeName': ['account.setName'],
  'title.account.changeAvatar': ['account.setAvatar'],
  'title.account.sessions': ['account.sessions'],
};

const cache = new WeakMap<readonly ActionId[], readonly string[]>();

/** The ids of the rows that need one of `unavailable`; the same array for the same input. */
export function unavailableItemIds(unavailable: readonly ActionId[]): readonly string[] {
  const cached = cache.get(unavailable);
  if (cached !== undefined) return cached;
  const missing = new Set<string>(unavailable);
  const ids = allItems()
    .filter(
      (item) =>
        (item.effect?.kind === 'action' && missing.has(item.effect.id)) ||
        DIALOG_REQUIREMENTS[item.id]?.some((id) => missing.has(id)) === true,
    )
    .map((item) => item.id);
  cache.set(unavailable, ids);
  return ids;
}
