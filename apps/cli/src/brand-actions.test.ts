// brand.get, brand.set and brand.reset over a deck folder (docs/archive/rounds/PRODUCT.md 4.1, 8.3): the record
// is created at the shallowest missing ancestor, validated before the commit, read back by
// brand.get, one Undo (the reducer's inverse) takes one field back, a reset removes the record or
// one field and writes no revision when there is nothing to remove, and font.list answers the 26
// rows with a licence each. The temp deck is created from the repository's blank template.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { createDispatcher } from '@turboslide/agent/dispatch';
import type { ActionContext, Dispatcher } from '@turboslide/agent/dispatch';
import { catalogFamilyName } from '@turboslide/export/pptx/fonts-map';
import { typefaceFaceRules } from '@turboslide/render/fonts';
import { themeCss } from '@turboslide/render/theme-css';
import type { BrandKit } from '@turboslide/schema/brand';
import { kitTypefaceFiles, TYPEFACE_PREFIX } from '@turboslide/schema/brand';
import { FONT_IDS } from '@turboslide/schema/fonts';
import { openFileStore } from '@turboslide/store/file-store';
import { createDeck } from '@turboslide/store/templates';

import type { BrandGetResult, BrandResetResult, BrandSetResult } from './brand-actions.ts';
import { brandSetPlan, namedFamilies, registerBrandActions } from './brand-actions.ts';
import { lintLists } from './deps/theme.ts';
import type { StoreActionDeps } from './store-actions.ts';

const REPO_DECKS = join(import.meta.dirname, '..', '..', '..', 'decks');

let root: string;
let deckDir: string;
let dispatcher: Dispatcher;
const context: ActionContext = { author: { kind: 'human', name: 'tester' } };

function manifest(): { revision: number; brand?: Record<string, unknown> } {
  return JSON.parse(readFileSync(join(deckDir, 'deck.json'), 'utf8')) as {
    revision: number;
    brand?: Record<string, unknown>;
  };
}

describe('the brand kit actions over a deck folder', () => {
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'turboslide-brand-'));
    const decksDir = join(root, 'decks');
    mkdirSync(join(decksDir, 'templates'), { recursive: true });
    symlinkSync(join(REPO_DECKS, 'templates', 'blank'), join(decksDir, 'templates', 'blank'));
    const created = createDeck(decksDir, { name: 'Acme pitch', from: 'blank' });
    deckDir = created.dir;
    /* the blank template carries a record since Round 1 (H6 turns the GT mark off, B4a the frame
       and the counter); these tests read a deck without one, so the temp copy drops it */
    const record = manifest();
    delete record.brand;
    writeFileSync(join(deckDir, 'deck.json'), `${JSON.stringify(record, null, 2)}\n`);
    const store = openFileStore({ dir: deckDir });
    const deps: StoreActionDeps = { store, lint: lintLists() };
    dispatcher = createDispatcher();
    registerBrandActions(dispatcher, deps);
  });
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test('a typeface outside the catalog is stored as a file and drawn by the sheet', async () => {
    const dir = createDeck(join(root, 'decks'), { name: 'Typeface', from: 'blank' }).dir;
    const faces = createDispatcher();
    registerBrandActions(faces, { store: openFileStore({ dir }), lint: lintLists() });
    const bytes = Buffer.from('wOF2 typeface bytes');
    const set = (await faces.dispatch(
      'brand.set',
      {
        path: '/typefaces/text',
        value: {
          family: 'Whitney',
          faces: [
            {
              src: `data:font/woff2;base64,${bytes.toString('base64')}`,
              weight: 400,
              style: 'normal',
            },
          ],
        },
        baseRevision: 0,
      },
      context,
    )) as BrandSetResult;
    const src = set.brand.typefaces?.text?.faces?.[0]?.src ?? '';
    expect(src).toMatch(/^assets\/typeface\..+\.woff2$/);
    expect(set.value).toEqual({
      family: 'Whitney',
      faces: [{ src, weight: 400, style: 'normal' }],
    });
    expect(readFileSync(join(dir, src))).toEqual(bytes);
    expect(kitTypefaceFiles(set.brand)).toEqual([src]);
    const deck = { brand: set.brand, theme: 'general-translation' as const };
    expect(themeCss(deck)).toContain(`--text: '${TYPEFACE_PREFIX}Whitney', 'Inter'`);
    expect(typefaceFaceRules(set.brand, (path) => `/base/${path}`)).toContain(
      `src: url('/base/${src}') format('woff2')`,
    );
    expect(catalogFamilyName(`"${TYPEFACE_PREFIX}Whitney", sans-serif`)).toBe('Whitney');
    await expect(
      faces.dispatch(
        'brand.set',
        {
          path: '/typefaces/display',
          value: {
            family: 'Not a font',
            faces: [{ src: 'data:font/woff2;base64,AAAAAAAA', weight: 400, style: 'normal' }],
          },
          baseRevision: 1,
        },
        context,
      ),
    ).rejects.toThrow('woff2, woff, ttf or otf');
  });

  test('a font role keeps the name it is given and falls back to a face the sheet can draw', () => {
    const set = (value: unknown, brand?: BrandKit, path = '/fonts/text') =>
      brandSetPlan(brand === undefined ? {} : { brand }, { path, value, baseRevision: 0 }).brand;
    expect(namedFamilies(`"Acme, Inc", 'DM Sans', ui-sans-serif, system-ui, sans-serif`)).toEqual([
      'Acme, Inc',
      'DM Sans',
    ]);
    expect(set('dm-sans')).toEqual({ fonts: { text: 'dm-sans' } });
    expect(set("'dm sans', sans-serif")).toEqual({ fonts: { text: 'dm-sans' } });
    const whitney = set("'Whitney', 'Lato', sans-serif");
    expect(whitney).toEqual({
      typefaces: { text: { family: 'Whitney' } },
      fonts: { text: 'lato' },
    });
    const deck = { brand: whitney, theme: 'simple' as const };
    expect(themeCss(deck)).toContain(`--text: '${TYPEFACE_PREFIX}Whitney', 'Whitney', 'Lato'`);
    expect(typefaceFaceRules(whitney, (path) => path)).toBe('');
    // no catalog face named: the theme's stands behind it
    const alone = set('Whitney');
    expect(alone).toEqual({ typefaces: { text: { family: 'Whitney' } } });
    expect(themeCss({ brand: alone, theme: 'simple' })).toContain("'Whitney', 'Inter'");
    // files already stored for the name stay
    const face = { src: 'assets/w.woff2', weight: 400, style: 'normal' as const };
    const stored: BrandKit = { typefaces: { text: { family: 'Whitney', faces: [face] } } };
    expect(set("'whitney', sans-serif", stored)).toEqual(stored);
    expect(
      brandSetPlan({ brand: stored }, { path: '/fonts/text', value: 'Whitney', baseRevision: 0 })
        .mutations,
    ).toEqual([]);
    expect(set("'Lora', serif", stored)).toEqual({ typefaces: {}, fonts: { text: 'lora' } });
    // nothing named leaves the theme's face
    expect(set('system-ui, sans-serif')).toEqual({});
    expect(set('sans-serif', { fonts: { text: 'lora' } })).toEqual({ fonts: {} });
  });

  test('brand.get answers an empty record for a deck without one', async () => {
    const got = (await dispatcher.dispatch('brand.get', {}, context)) as BrandGetResult;
    expect(got).toEqual({ brand: {}, own: false, revision: 0 });
  });

  test('brand.set creates the record at the shallowest missing ancestor and validates it', async () => {
    const set = (await dispatcher.dispatch(
      'brand.set',
      { path: '/colors/light/primary', value: '#0b3d91', baseRevision: 0 },
      context,
    )) as BrandSetResult;
    expect(set.revision).toBe(1);
    expect(set.brand).toEqual({ colors: { light: { primary: '#0b3d91' } } });
    expect(manifest().brand).toEqual({ colors: { light: { primary: '#0b3d91' } } });
    const again = (await dispatcher.dispatch(
      'brand.set',
      { path: '/fonts/display', value: 'playfair-display', baseRevision: 1 },
      context,
    )) as BrandSetResult;
    expect(again.brand.fonts).toEqual({ display: 'playfair-display' });
    const got = (await dispatcher.dispatch('brand.get', {}, context)) as BrandGetResult;
    expect(got.own).toBe(true);
    expect(got.brand.colors?.light?.primary).toBe('#0b3d91');
    /* the invalid writes are refused before the commit, with the revision unchanged */
    await expect(
      dispatcher.dispatch(
        'brand.set',
        { path: '/colors/light/muted', value: '#000000', baseRevision: 2 },
        context,
      ),
    ).rejects.toThrow(/muted|Unrecognized/);
    await expect(
      dispatcher.dispatch(
        'brand.set',
        { path: '/fonts/display', value: 'comic-sans', baseRevision: 2 },
        context,
      ),
    ).rejects.toThrow();
    await expect(
      dispatcher.dispatch('brand.set', { path: '/title', value: 'x', baseRevision: 2 }, context),
    ).rejects.toThrow();
    expect(manifest().revision).toBe(2);
  });

  test('a stale base is a conflict', async () => {
    await expect(
      dispatcher.dispatch(
        'brand.set',
        { path: '/frame/rails', value: false, baseRevision: 0 },
        context,
      ),
    ).rejects.toThrow();
  });

  test('brand.reset removes one field, then the record, and writes nothing when there is nothing to remove', async () => {
    const one = (await dispatcher.dispatch(
      'brand.reset',
      { path: '/fonts/display', baseRevision: 2 },
      context,
    )) as BrandResetResult;
    expect(one.changed).toBe(true);
    expect(one.brand.fonts).toEqual({});
    const all = (await dispatcher.dispatch(
      'brand.reset',
      { baseRevision: 3 },
      context,
    )) as BrandResetResult;
    expect(all.changed).toBe(true);
    expect(all.brand).toEqual({});
    expect(manifest().brand).toBeUndefined();
    const none = (await dispatcher.dispatch(
      'brand.reset',
      { baseRevision: 4 },
      context,
    )) as BrandResetResult;
    expect(none.changed).toBe(false);
    expect(manifest().revision).toBe(4);
  });

  test('font.list answers the 26 catalog rows with a licence each', async () => {
    const list = (await dispatcher.dispatch('font.list', {}, context)) as {
      fonts: { id: string; licence: string; name: string }[];
    };
    expect(list.fonts.map((row) => row.id)).toEqual([...FONT_IDS]);
    expect(list.fonts.every((row) => /OFL 1\.1|Apache 2\.0/.test(row.licence))).toBe(true);
    expect(list.fonts.find((row) => row.id === 'playfair-display')?.name).toBe('Playfair Display');
  });
});
