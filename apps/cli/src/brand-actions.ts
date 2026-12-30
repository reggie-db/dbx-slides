// The brand kit's handlers (docs/archive/rounds/PRODUCT.md 4.1; B5a): brand.get, brand.set and brand.reset over a
// deck store, and font.list, on every transport through one dispatcher registration
// (`registerBrandActions`), the way registerStoreActions registers the store actions. Every write
// is one `deck.set` mutation under `/brand` (the reducer's DECK_SET_ROOTS gains the root; the
// `deck.set` action's own pointer regex stays closed to it, so these handlers are the one write
// path), written at the shallowest missing ancestor of the pointer so one Undo reverts exactly
// the field (schema brand.ts brandWriteMutation), and the record is validated by brandKitSchema
// before the commit, so a stored deck never carries a slot the renderer does not know. The page's
// window transport runs the same plans through its own commit (`brandSetPlan`, `brandResetPlan`),
// so the three transports and the editor agree on the mutation and the history label. This
// module stays free of `node:` imports: the editor page imports this graph.
import type { ActionContext, Dispatcher } from '@turboslide/agent/dispatch';
import type { BrandKit, BrandMutation } from '@turboslide/schema/brand';
import {
  brandAfter,
  brandResetMutations,
  brandWriteLabel,
  brandWriteMutation,
  checkBrandKit,
} from '@turboslide/schema/brand';
import type { Deck, DeckDocument } from '@turboslide/schema/deck';
import type { FontId } from '@turboslide/schema/fonts';
import { FONT_IDS, isFontId } from '@turboslide/schema/fonts';
import { FONT_NAMES } from '@turboslide/fonts/names';
import { catalogSummary } from '@turboslide/fonts/summary';
import { assetDigest } from '@turboslide/headless/capture/intake';

import { fontDataUrlBytes } from './typeface.ts';

import { commit } from './store-actions.ts';
import type { StoreActionDeps, WriteContext } from './store-actions.ts';

type Rev = { baseRevision: number };
export type BrandSetInput = Rev & { path: string; value?: unknown };
export type BrandResetInput = Rev & { path?: string };

export type BrandGetResult = { brand: BrandKit; own: boolean; revision: number };
export type BrandSetResult = { path: string; value?: unknown; brand: BrandKit; revision: number };
export type BrandResetResult = { brand: BrandKit; revision: number; changed: boolean };

/** The plan of one write: the mutation, the history label and the record it leaves. */
export type BrandPlan = { mutations: BrandMutation[]; label: string; brand: BrandKit };

/** What brand.get answers for a manifest. */
export function brandGet(deck: Pick<Deck, 'brand' | 'revision'>): BrandGetResult {
  return { brand: deck.brand ?? {}, own: deck.brand !== undefined, revision: deck.revision };
}

/** CSS keywords and platform aliases, which name no typeface. */
const GENERIC_FAMILY =
  /^(?:serif|sans-serif|monospace|cursive|fantasy|math|emoji|system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont|inherit|initial|unset)$/i;

/** The typefaces a CSS `font-family` value names, in order. */
export function namedFamilies(stack: string): string[] {
  return [...stack.matchAll(/"([^"]*)"|'([^']*)'|([^,'"]+)/g)]
    .map((match) => (match[1] ?? match[2] ?? match[3] ?? '').trim().replace(/\s+/g, ' '))
    .filter((name) => name !== '' && !GENERIC_FAMILY.test(name));
}

function catalogId(name: string): FontId | undefined {
  return FONT_IDS.find((id) => FONT_NAMES[id].toLowerCase() === name.toLowerCase());
}

/**
 * A font role given by name, as a brand package spells it (`'Whitney', 'DM Sans', sans-serif`),
 * as the writes that keep the name: a catalog face by its id; any other as the role's typeface,
 * over the first catalog face behind it. Files already stored for that typeface stay. A value
 * that names nothing leaves the role to the theme. Null for an id, which is written as it is.
 */
function namedFontWrites(
  deck: Pick<Deck, 'brand'>,
  { path, value }: BrandSetInput,
): [string, unknown][] | null {
  const role = path === '/fonts/display' ? 'display' : path === '/fonts/text' ? 'text' : null;
  if (role === null || typeof value !== 'string' || isFontId(value)) return null;
  const families = namedFamilies(value);
  // a lone lowercase slug is a mistyped catalog id, which the schema refuses
  if (families.length === 1 && /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(value)) return null;
  const [first] = families;
  const custom = first !== undefined && catalogId(first) === undefined ? first : undefined;
  const drawn = families.map(catalogId).find((id) => id !== undefined);
  const current = deck.brand?.typefaces?.[role];
  const writes: [string, unknown][] = [];
  if (custom === undefined) {
    if (current !== undefined) writes.push([`/typefaces/${role}`, undefined]);
  } else if (current?.family.toLowerCase() !== custom.toLowerCase()) {
    writes.push([`/typefaces/${role}`, { family: custom }]);
  }
  if (drawn !== undefined) writes.push([path, drawn]);
  else if (custom === undefined && deck.brand?.fonts?.[role] !== undefined)
    writes.push([path, undefined]);
  return writes;
}

/**
 * The plan of brand.set: the pointer write and the record it leaves, refused as a TypeError (400)
 * when the pointer is outside the kit or the record after the write does not validate.
 */
export function brandSetPlan(deck: Pick<Deck, 'brand'>, input: BrandSetInput): BrandPlan {
  const mutations: BrandMutation[] = [];
  let brand = deck.brand;
  for (const [path, value] of namedFontWrites(deck, input) ?? [[input.path, input.value]]) {
    const host = brand === undefined ? {} : { brand };
    const mutation = brandWriteMutation(host, path, value);
    mutations.push(mutation);
    brand = brandAfter(host, mutation);
  }
  const checked = checkBrandKit(brand ?? {});
  if ('refused' in checked) throw new TypeError(`brand.set: ${checked.refused}`);
  return { mutations, label: brandWriteLabel(input.path), brand: checked.kit };
}

/** The plan of brand.reset: the record or one field removed; no mutation when there is nothing to remove. */
export function brandResetPlan(
  deck: Pick<Deck, 'brand'>,
  input: BrandResetInput,
  defaultKitName?: string,
): BrandPlan {
  const mutations = brandResetMutations(deck, input.path);
  const label =
    input.path === undefined || input.path === '' || input.path === '/'
      ? `Reset to ${defaultKitName ?? 'the default kit'}`
      : `${brandWriteLabel(input.path)} reset`;
  const after =
    mutations.length === 0 ? deck.brand : brandAfter(deck, mutations[0] as BrandMutation);
  return { mutations, label, brand: after ?? {} };
}

export async function brandSet(
  deps: StoreActionDeps,
  ctx: WriteContext,
  request: BrandSetInput,
): Promise<BrandSetResult> {
  const input = request.path.startsWith('/typefaces')
    ? { ...request, value: await storeTypefaces(deps, request.value) }
    : request;
  const { document } = await deps.store.read();
  const plan = brandSetPlan(document.deck, input);
  if (plan.mutations.length === 0)
    return {
      path: input.path,
      ...(input.value !== undefined ? { value: input.value } : {}),
      brand: plan.brand,
      revision: document.deck.revision,
    };
  const committed = await commit(
    deps,
    { ...ctx, note: ctx.note ?? plan.label },
    input.baseRevision,
    plan.mutations,
  );
  return {
    path: input.path,
    ...(input.value !== undefined ? { value: input.value } : {}),
    brand: committed.document.deck.brand ?? {},
    revision: committed.revision,
  };
}

export async function brandReset(
  deps: StoreActionDeps,
  ctx: WriteContext,
  input: BrandResetInput,
): Promise<BrandResetResult> {
  const { document } = await deps.store.read();
  const plan = brandResetPlan(document.deck, input);
  if (plan.mutations.length === 0)
    return { brand: document.deck.brand ?? {}, revision: document.deck.revision, changed: false };
  const committed = await commit(
    deps,
    { ...ctx, note: ctx.note ?? plan.label },
    input.baseRevision,
    plan.mutations,
  );
  return {
    brand: committed.document.deck.brand ?? {},
    revision: committed.revision,
    changed: true,
  };
}

/**
 * Stores every font sent as a data URL and returns the value with each `src` naming its file,
 * so the record and the answer never carry the bytes. Anything else passes through for the
 * schema to judge.
 */
async function storeTypefaces(deps: StoreActionDeps, value: unknown): Promise<unknown> {
  if (typeof value === 'string') {
    if (!value.startsWith('data:')) return value;
    const font = fontDataUrlBytes(value);
    const relative = `assets/typeface.${assetDigest(font.bytes)}.${font.extension}`;
    return (await deps.store.putAsset(relative, font.bytes)).relative;
  }
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const entry of value) out.push(await storeTypefaces(deps, entry));
    return out;
  }
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) out[key] = await storeTypefaces(deps, entry);
  return out;
}

/** The one implementation of font.list: the catalog summary in the action's output shape. */
export function fontList(): ReturnType<typeof catalogSummary> {
  return catalogSummary();
}

/** The handlers this lane registers on a dispatcher: brand.get, brand.set, brand.reset and font.list. */
export function registerBrandActions(dispatcher: Dispatcher, deps: StoreActionDeps): void {
  dispatcher.register('brand.get', async () => brandGet((await deps.store.read()).document.deck));
  dispatcher.register('brand.set', (input, ctx: ActionContext) =>
    brandSet(deps, ctx, input as BrandSetInput),
  );
  dispatcher.register('brand.reset', (input, ctx: ActionContext) =>
    brandReset(deps, ctx, input as BrandResetInput),
  );
  dispatcher.register('font.list', () => fontList());
}

/** For a caller that holds the document already (the page): the same three answers over a value. */
export function brandOf(document: DeckDocument): BrandGetResult {
  return brandGet(document.deck);
}
