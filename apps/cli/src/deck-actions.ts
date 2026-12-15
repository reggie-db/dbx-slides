// Native deck action handlers shared by transports, without importing CLI/browser commands.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ActionContext, Dispatcher } from '@turboslide/agent/dispatch';
import { GT_THEME_ID, LEGACY_THEME_ID } from '@turboslide/schema/brand';
import { ConflictError } from '@turboslide/schema/errors';
import { loadDeckDir } from '@turboslide/store/file-store';
import { checkRevision } from '@turboslide/store/hosted';
import {
  StaleRevisionError,
  copyDeck,
  createDeck,
  deleteTemplate,
  listDeckHeads,
  readDefaultTemplateId,
  readTemplateIndex,
  removeDeck,
  renameTemplate,
  restoreDeck,
  saveTemplate,
  setDefaultTemplate,
  templateSlides,
  trashDeck,
  updateTemplate,
} from '@turboslide/store/templates';
import type {
  CopyDeckInput,
  CopyDeckResult,
  CreateDeckInput,
  DeckHead,
  TrashState,
} from '@turboslide/store/templates';
import { commit } from './store-actions.ts';
import type { StoreActionDeps, WriteContext } from './store-actions.ts';
import { themeList } from './theme-actions.ts';

export type DeckRenameInput = { name: string; baseRevision: number };
export type DeckRenameResult = { title: string; revision: number };

/** deck.rename as a function from the action's input to its output, over the store. */
export async function deckRename(
  deps: StoreActionDeps,
  ctx: WriteContext,
  input: DeckRenameInput,
): Promise<DeckRenameResult> {
  const name = input.name.trim();
  if (name === '') throw new TypeError('deck.rename: name must not be empty');
  const committed = await commit(deps, ctx, input.baseRevision, [
    { op: 'deck.set', path: '/title', value: name },
  ]);
  return { title: committed.document.deck.title, revision: committed.revision };
}

export type DeckSetInput = { path: string; value?: unknown; baseRevision: number };
export type DeckSetResult = { path: string; value?: unknown; revision: number };

/** The value at a JSON pointer of the manifest, or undefined. */
function manifestValue(deck: unknown, path: string): unknown {
  let node: unknown = deck;
  for (const key of path.split('/').slice(1)) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

/**
 * deck.set as a function from the action's input to its output, over the store (gslides-parity
 * SPEC 7.2.3 to 7.2.5): one deck.set mutation; the reducer refuses every root but title, theme
 * and defaults, and refuses trashedAt (deck.trash and deck.restore write it).
 */
export async function deckSet(
  deps: StoreActionDeps,
  ctx: WriteContext,
  input: DeckSetInput,
): Promise<DeckSetResult> {
  // the legacy id of General Translation is stored as the theme's id (docs/DESIGN.md 7.8, 7.9)
  const value =
    input.path === '/theme' && input.value === LEGACY_THEME_ID ? GT_THEME_ID : input.value;
  const committed = await commit(deps, ctx, input.baseRevision, [
    {
      op: 'deck.set',
      path: input.path,
      ...(value === undefined ? {} : { value }),
    },
  ]);
  const stored = manifestValue(committed.document.deck, input.path);
  return {
    path: input.path,
    ...(stored === undefined ? {} : { value: stored }),
    revision: committed.revision,
  };
}

export type DeckListInput = { includeTrashed?: boolean };
export type DeckCopyInput = CopyDeckInput & { baseRevision: number };
export type DeckIdInput = { id: string; baseRevision: number };

/** A stale base against a deck folder is the ConflictError every transport maps to 409. */
function mapStale<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof StaleRevisionError)
      throw new ConflictError(error.message, { currentRevision: error.currentRevision });
    throw error;
  }
}

/** deck.list over a decks folder (gslides-parity SPEC 7.5). */
export function deckList(decksDir: string, input: DeckListInput = {}): DeckHead[] {
  return listDeckHeads(decksDir, input.includeTrashed === true ? { includeTrashed: true } : {});
}

/**
 * deck.copy: the source's revision must be the one the caller read; with `atRevision` the copy
 * holds the document at that revision, rebuilt from the folder's version log (store copyDeck).
 */
export function deckCopy(decksDir: string, input: DeckCopyInput): CopyDeckResult {
  return mapStale(() => {
    const dir = join(decksDir, input.id);
    if (!existsSync(join(dir, 'deck.json')))
      throw new RangeError(`No deck ${input.id} under decks/`);
    const revision = loadDeckDir(dir).document.deck.revision;
    if (revision !== input.baseRevision)
      throw new StaleRevisionError(input.id, input.baseRevision, revision);
    const { baseRevision: _base, ...rest } = input;
    return copyDeck(decksDir, rest);
  });
}

export function deckTrash(decksDir: string, input: DeckIdInput): TrashState {
  return mapStale(() => trashDeck(decksDir, input.id, { baseRevision: input.baseRevision }));
}

export function deckRestore(decksDir: string, input: DeckIdInput): TrashState {
  return mapStale(() => restoreDeck(decksDir, input.id, { baseRevision: input.baseRevision }));
}

export function deckRemove(
  decksDir: string,
  input: DeckIdInput & { confirm: true },
): { id: string; removed: true } {
  if (input.confirm !== true) throw new TypeError('deck.remove needs confirm: true');
  return mapStale(() => removeDeck(decksDir, input.id, { baseRevision: input.baseRevision }));
}

/**
 * Registers the deck level actions on a dispatcher (the MCP server): deck.create, deck.rename and
 * the parity round's deck.list, deck.copy, deck.trash and deck.restore, over the decks folder.
 * deck.remove is not on the mcp transport; the CLI and the Trash page call it.
 */
export function registerDeckActions(
  dispatcher: Dispatcher,
  deps: StoreActionDeps & { decksDir: string },
): void {
  /* without `from` the deployment default, the template /new starts from (docs/DESIGN.md 7.3,
     G10): Blank, one title slide in the Simple theme, unless Use for new presentations names
     another */
  dispatcher.register('deck.create', (input) => {
    const given = input as Omit<CreateDeckInput, 'from'> & { from?: string };
    return createDeck(deps.decksDir, {
      ...given,
      from: given.from ?? readDefaultTemplateId(deps.decksDir),
    });
  });
  dispatcher.register('deck.rename', (input, context: ActionContext) =>
    deckRename(deps, context, input as DeckRenameInput),
  );
  dispatcher.register('deck.set', (input, context: ActionContext) =>
    deckSet(deps, context, input as DeckSetInput),
  );
  dispatcher.register('deck.list', (input) => deckList(deps.decksDir, input as DeckListInput));
  // the theme library (docs/DESIGN.md 7.8): a read of packages/theme's records, no deck needed
  dispatcher.register('theme.list', () => themeList());
  dispatcher.register('deck.copy', (input) => deckCopy(deps.decksDir, input as DeckCopyInput));
  dispatcher.register('deck.trash', (input) => deckTrash(deps.decksDir, input as DeckIdInput));
  dispatcher.register('deck.restore', (input) => deckRestore(deps.decksDir, input as DeckIdInput));
  dispatcher.register('deck.remove', (input) =>
    deckRemove(deps.decksDir, input as DeckIdInput & { confirm: true }),
  );
  /* the templates of the product round over the same folder (docs/archive/rounds/PRODUCT.md 4.3; build/b5b.md
     R3): the two reads, Save as template and Replace with the source deck's revision checked, and
     the three deckless writes; a checkout's holder is its owner, so no scope check here and
     `manage` is true */
  dispatcher.register('template.list', () => ({
    templates: readTemplateIndex(deps.decksDir),
    default: readDefaultTemplateId(deps.decksDir),
    manage: true,
  }));
  dispatcher.register('template.slides', (input) =>
    templateSlides(deps.decksDir, (input as { id: string }).id),
  );
  dispatcher.register('template.create', (input) => {
    const { deckId, name, sentence, baseRevision } = input as {
      deckId: string;
      name: string;
      sentence?: string;
      baseRevision: number;
    };
    checkRevision(deps.decksDir, deckId, baseRevision);
    return saveTemplate(deps.decksDir, {
      deckId,
      name,
      ...(sentence === undefined ? {} : { sentence }),
    });
  });
  dispatcher.register('template.update', (input) => {
    const { id, deckId, sentence, baseRevision } = input as {
      id: string;
      deckId: string;
      sentence?: string;
      baseRevision: number;
    };
    checkRevision(deps.decksDir, deckId, baseRevision);
    return updateTemplate(deps.decksDir, {
      id,
      deckId,
      ...(sentence === undefined ? {} : { sentence }),
    });
  });
  dispatcher.register('template.rename', (input) =>
    renameTemplate(deps.decksDir, input as { id: string; name: string }),
  );
  dispatcher.register('template.delete', (input) => {
    const { id, confirm } = input as { id: string; confirm?: boolean };
    if (confirm !== true) throw new TypeError('template.delete needs confirm: true');
    return deleteTemplate(deps.decksDir, { id });
  });
  dispatcher.register('template.setDefault', (input) =>
    setDefaultTemplate(deps.decksDir, (input as { id: string }).id),
  );
}
