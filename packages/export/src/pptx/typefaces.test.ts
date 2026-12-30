// The brand kit's own typefaces under --embed-fonts: a stored web font leaves as a static file
// named after its family and weight, its runs name it, and a file that cannot travel is reported.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import type { KitTypefaces } from '@turboslide/schema/brand';
import { TYPEFACE_PREFIX } from '@turboslide/schema/brand';

import { readTtfInfo } from '../ooxml/fonts.ts';
import type { SceneStyle } from '../scene/types.ts';
import { faceFor } from './text.ts';
import { loadTypefaceCuts, typefaceFonts } from './typefaces.ts';

const FONT = readFileSync(
  resolve(import.meta.dirname, '../../../fonts/assets/bebas-neue/bebas-neue-400.woff2'),
);

describe('the brand typefaces an export embeds', () => {
  const dir = mkdtempSync(join(tmpdir(), 'turboslide-typefaces-'));
  const face = (src: string, weight: number, style: 'normal' | 'italic' = 'normal') => ({
    src: `assets/${src}`,
    weight,
    style,
  });
  const kit: KitTypefaces = {
    text: {
      family: 'Acme Sans',
      faces: [
        face('a.woff2', 400),
        face('a.woff2', 600),
        face('a.woff2', 700),
        face('a.woff2', 375, 'italic'),
        face('broken.woff2', 300),
        { src: 'assets/a.woff2', weight: { min: 100, max: 900 }, style: 'normal' },
      ],
    },
  };
  beforeAll(() => {
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets/a.woff2'), FONT);
    writeFileSync(join(dir, 'assets/broken.woff2'), 'wOF2 not a font');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test('names each file after its family and weight and reports the ones left out', async () => {
    const { cuts, warnings } = await loadTypefaceCuts(kit, dir);
    const own = cuts.get('Acme Sans') ?? [];
    expect(own.map(({ family, slot }) => [family, slot])).toEqual([
      ['Acme Sans', 'regular'],
      ['Acme Sans SemiBold', 'regular'],
      ['Acme Sans', 'bold'],
      ['Acme Sans 375', 'italic'],
    ]);
    for (const { family, slot, weight, italic, ttf } of own) {
      const info = readTtfInfo(ttf);
      expect(info.family).toBe(family);
      // the source file says 400 upright for all of them
      expect([info.weightClass, info.italic]).toEqual([weight, italic]);
      expect(info.subfamily).toBe(
        { regular: 'Regular', bold: 'Bold', italic: 'Italic' }[slot as 'bold'],
      );
      expect(info.numGlyphs).toBeGreaterThan(100);
      // a font file sums to this constant when its table checksums and adjustment are right
      const view = new DataView(ttf.buffer, ttf.byteOffset, ttf.byteLength);
      let sum = 0;
      for (let at = 0; at < ttf.byteLength; at += 4) sum = (sum + view.getUint32(at)) >>> 0;
      expect(sum).toBe(0xb1b0afba);
    }
    expect(warnings).toHaveLength(2);
    expect(warnings[1]).toContain('variable font');
  });

  test('a typeface known by name alone is named and carries no file', async () => {
    expect(await loadTypefaceCuts({ text: { family: 'Whitney' } }, dir)).toEqual({
      cuts: new Map([['Whitney', []]]),
      warnings: [],
    });
    const family = `"${TYPEFACE_PREFIX}Whitney", Whitney, Inter, sans-serif`;
    const style = { family, size: 24, weight: 400, mono: false, features: 'normal' } as SceneStyle;
    expect(faceFor(style, 'standard', true, new Map([['Whitney', []]])).family).toBe('Whitney');
  });

  test('a run names the file of its weight, and only named families are embedded', async () => {
    const { cuts } = await loadTypefaceCuts(kit, dir);
    const style = {
      family: `${TYPEFACE_PREFIX}Acme Sans`,
      size: 24,
      mono: false,
      features: 'normal',
    } as SceneStyle;
    expect(faceFor({ ...style, weight: 600 }, 'standard', true, cuts)).toEqual({
      family: 'Acme Sans SemiBold',
      bold: false,
    });
    expect(faceFor({ ...style, weight: 700 }, 'standard', true, cuts)).toEqual({
      family: 'Acme Sans',
      bold: true,
    });
    expect(faceFor({ ...style, weight: 600 }, 'standard')).toEqual({
      family: 'Acme Sans',
      bold: true,
    });
    const fonts = typefaceFonts(
      new Map([
        ['Acme Sans', new Set(['regular', 'italic'] as const)],
        ['Inter', new Set(['regular'] as const)],
      ]),
      cuts,
    );
    expect(fonts.map(({ family, slot }) => [family, slot])).toEqual([['Acme Sans', 'regular']]);
  });
});
