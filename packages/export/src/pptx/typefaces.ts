// The brand kit's own typefaces in Editable text under --embed-fonts (docs/pptx.md): the deck
// stores web font files, PowerPoint reads TrueType or OpenType, and web fonts often hide or share
// their names. Each static file is unpacked and named after the family and weight its runs use.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

import decompressWoff2 from 'wawoff2/decompress.js';

import type { ExportCut } from '@turboslide/fonts/export-cuts';
import { exportCutFamily, exportCutSlot, exportSlotStyle } from '@turboslide/fonts/export-cuts';
import type { KitTypefaces } from '@turboslide/schema/brand';

import type { EmbedFont, FontSlot } from '../ooxml/fonts.ts';
import { SLOT_FALLBACK } from './fonts-map.ts';

export type TypefaceCut = Pick<ExportCut, 'family' | 'slot' | 'weight' | 'italic' | 'band'> & {
  ttf: Uint8Array;
};
/** The embeddable cuts of each brand typeface, by the family name the brand kit gives it. */
export type TypefaceCuts = ReadonlyMap<string, readonly TypefaceCut[]>;

type Table = { tag: string; data: Uint8Array };

const viewOf = (bytes: Uint8Array): DataView =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const tagAt = (bytes: Uint8Array, at: number): string =>
  Buffer.from(bytes.subarray(at, at + 4)).toString('latin1');

/** The tables of a TrueType or OpenType file, or of a woff, whose tables are deflated. */
function readTables(bytes: Uint8Array): { flavor: number; tables: Table[] } {
  const view = viewOf(bytes);
  const woff = tagAt(bytes, 0) === 'wOFF';
  const count = view.getUint16(woff ? 12 : 4);
  const tables = Array.from({ length: count }, (_, index): Table => {
    const at = woff ? 44 + index * 20 : 12 + index * 16;
    const offset = view.getUint32(at + (woff ? 4 : 8));
    const stored = view.getUint32(at + (woff ? 8 : 12));
    const data = bytes.subarray(offset, offset + stored);
    const packed = woff && stored < view.getUint32(at + 12);
    return { tag: tagAt(bytes, at), data: packed ? new Uint8Array(inflateSync(data)) : data };
  });
  return { flavor: view.getUint32(woff ? 4 : 0), tables };
}

function checksum(data: Uint8Array): number {
  const padded = Buffer.alloc(Math.ceil(data.length / 4) * 4);
  padded.set(data);
  let sum = 0;
  for (let at = 0; at < padded.length; at += 4) sum = (sum + padded.readUInt32BE(at)) >>> 0;
  return sum;
}

function writeTables(flavor: number, source: readonly Table[]): Uint8Array {
  // head's checkSumAdjustment counts as zero in every checksum
  const tables = [...source]
    .sort((a, b) => (a.tag < b.tag ? -1 : 1))
    .map(({ tag, data }) => {
      const copy = Buffer.from(data);
      if (tag === 'head') copy.writeUInt32BE(0, 8);
      return { tag, data: copy };
    });
  const power = Math.floor(Math.log2(tables.length));
  const start = 12 + tables.length * 16;
  const size = tables.reduce((sum, { data }) => sum + Math.ceil(data.length / 4) * 4, start);
  const out = Buffer.alloc(size);
  out.writeUInt32BE(flavor, 0);
  out.writeUInt16BE(tables.length, 4);
  out.writeUInt16BE(2 ** power * 16, 6);
  out.writeUInt16BE(power, 8);
  out.writeUInt16BE((tables.length - 2 ** power) * 16, 10);
  let offset = start;
  let head = 0;
  tables.forEach(({ tag, data }, index) => {
    const at = 12 + index * 16;
    out.write(tag, at, 'latin1');
    out.writeUInt32BE(checksum(data), at + 4);
    out.writeUInt32BE(offset, at + 8);
    out.writeUInt32BE(data.length, at + 12);
    data.copy(out, offset);
    if (tag === 'head') head = offset;
    offset += Math.ceil(data.length / 4) * 4;
  });
  if (head > 0) out.writeUInt32BE((0xb1b0afba - checksum(out)) >>> 0, head + 8);
  return new Uint8Array(out);
}

/** Name IDs replaced by the cut's: family, style, unique id, full, PostScript and typographic names. */
const REPLACED_NAMES = new Set([1, 2, 3, 4, 6, 16, 17, 21, 22, 25]);

/** The name table under the cut's names; copyright, trademark and license records are kept. */
function renamed(source: Uint8Array | undefined, family: string, style: string): Uint8Array {
  const kept: { key: number[]; data: Uint8Array }[] = [];
  if (source !== undefined) {
    const view = viewOf(source);
    const strings = view.getUint16(4);
    for (let index = 0; index < view.getUint16(2); index += 1) {
      const at = 6 + index * 12;
      const key = [0, 2, 4, 6].map((field) => view.getUint16(at + field));
      const offset = strings + view.getUint16(at + 10);
      // language tag records (format 1) are not carried, so neither are names that point at them
      if (REPLACED_NAMES.has(key[3] ?? 0) || (key[2] ?? 0) >= 0x8000) continue;
      kept.push({ key, data: source.subarray(offset, offset + view.getUint16(at + 8)) });
    }
  }
  const full = style === 'Regular' ? family : `${family} ${style}`;
  const postScript = `${family}-${style}`.replace(/[^A-Za-z0-9-]/g, '').slice(0, 63);
  const own: [number, string][] = [
    [1, family],
    [2, style],
    [3, postScript],
    [4, full],
    [6, postScript],
  ];
  for (const [id, value] of own)
    kept.push({ key: [3, 1, 0x409, id], data: Buffer.from(value, 'utf16le').swap16() });
  kept.sort((a, b) => a.key.map((v, i) => v - (b.key[i] ?? 0)).find((d) => d !== 0) ?? 0);
  const header = Buffer.alloc(6 + kept.length * 12);
  header.writeUInt16BE(kept.length, 2);
  header.writeUInt16BE(header.length, 4);
  let offset = 0;
  kept.forEach(({ key, data }, index) => {
    [...key, data.length, offset].forEach((value, field) =>
      header.writeUInt16BE(value, 6 + index * 12 + field * 2),
    );
    offset += data.length;
  });
  return new Uint8Array(Buffer.concat([header, ...kept.map(({ data }) => data)]));
}

/**
 * The weight and style records viewers match a run's face by. Web fonts often carry numbers of
 * their own (a Bold that says 400), which would draw regular text in the bold file. The embedding
 * permission (fsType) is never touched.
 */
function restyled({ tag, data }: Table, slot: FontSlot, weight: number): Table {
  const bold = slot === 'bold' || slot === 'boldItalic';
  const italic = slot === 'italic' || slot === 'boldItalic';
  if (tag === 'OS/2') {
    const copy = Buffer.from(data);
    copy.writeUInt16BE(weight, 4);
    // fsSelection: bit 0 italic, bit 5 bold, bit 6 regular
    const style = (italic ? 1 : 0) | (bold ? 0x20 : 0) | (bold || italic ? 0 : 0x40);
    copy.writeUInt16BE((copy.readUInt16BE(62) & ~0x61) | style, 62);
    return { tag, data: copy };
  }
  if (tag === 'head') {
    const copy = Buffer.from(data);
    copy.writeUInt16BE((copy.readUInt16BE(44) & ~3) | (bold ? 1 : 0) | (italic ? 2 : 0), 44);
    return { tag, data: copy };
  }
  return { tag, data };
}

/** A stored font file as the static TrueType or OpenType file PowerPoint embeds. */
export async function typefaceFile(
  bytes: Uint8Array,
  family: string,
  slot: FontSlot,
  weight: number,
): Promise<Uint8Array> {
  const file = tagAt(bytes, 0) === 'wOF2' ? await decompressWoff2(Buffer.from(bytes)) : bytes;
  const { flavor, tables } = readTables(file);
  if (tables.some(({ tag }) => tag === 'fvar'))
    throw new TypeError('a variable font has no single weight to embed');
  const name = tables.find(({ tag }) => tag === 'name')?.data;
  return writeTables(flavor, [
    // a signature covers the bytes as shipped
    ...tables
      .filter(({ tag }) => tag !== 'name' && tag !== 'DSIG')
      .map((table) => restyled(table, slot, weight)),
    { tag: 'name', data: renamed(name, family, exportSlotStyle(slot)) },
  ]);
}

/** Reads the brand kit's typeface files under the deck folder, and says which cannot be embedded. */
export async function loadTypefaceCuts(
  typefaces: KitTypefaces | undefined,
  deckDir: string,
): Promise<{ cuts: TypefaceCuts; warnings: string[] }> {
  const cuts = new Map<string, TypefaceCut[]>();
  const warnings: string[] = [];
  for (const typeface of [typefaces?.display, typefaces?.text]) {
    if (typeface === undefined || cuts.has(typeface.family)) continue;
    const list: TypefaceCut[] = [];
    cuts.set(typeface.family, list);
    for (const face of typeface.faces ?? []) {
      try {
        if (typeof face.weight !== 'number')
          throw new TypeError('a variable font has no single weight to embed');
        const { weight } = face;
        const italic = face.style !== 'normal';
        const slot = exportCutSlot(weight, italic);
        let family = exportCutFamily(typeface.family, weight, null);
        // a weight without a name of its own (375) must not take the family's Regular
        if (family === typeface.family && weight !== 400 && weight !== 700)
          family = `${family} ${weight}`;
        const ttf = await typefaceFile(
          await readFile(join(deckDir, face.src)),
          family,
          slot,
          weight,
        );
        list.push({ family, slot, weight, italic, band: null, ttf });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        warnings.push(`fonts: ${typeface.family} (${face.src}) not embedded: ${reason}`);
      }
    }
  }
  return { cuts, warnings };
}

/** The files for the brand typefaces the written runs name; every other family is left to the caller. */
export function typefaceFonts(
  used: ReadonlyMap<string, ReadonlySet<FontSlot>>,
  typefaces: TypefaceCuts,
): EmbedFont[] {
  const all = [...typefaces.values()].flat();
  return [...used].flatMap(([family, slots]) => {
    const cuts = all.filter((cut) => cut.family === family);
    const found = [...slots].flatMap((wanted) => {
      const cut = [wanted, ...SLOT_FALLBACK[wanted]]
        .map((slot) => cuts.find((candidate) => candidate.slot === slot))
        .find((candidate) => candidate !== undefined);
      return cut === undefined ? [] : [cut];
    });
    return [...new Set(found)].map(({ slot, ttf }) => ({ family, slot, ttf }));
  });
}
