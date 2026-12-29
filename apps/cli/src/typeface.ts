// Font files sent with brand.set as data URLs: the format is read from the bytes, never the label.

/** The largest font file a typeface face takes. */
export const MAX_TYPEFACE_BYTES = 2 * 1024 * 1024;

const SIGNATURES: ReadonlyArray<[string, string]> = [
  ['774f4632', 'woff2'],
  ['774f4646', 'woff'],
  ['4f54544f', 'otf'],
  ['00010000', 'ttf'],
  ['74727565', 'ttf'],
];

export function fontDataUrlBytes(url: string): { bytes: Uint8Array; extension: string } {
  const match = /^data:[\w.+/-]*;base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
  if (match?.[1] === undefined) throw new TypeError('brand.set: a font file is a base64 data URL');
  const bytes = new Uint8Array(Buffer.from(match[1], 'base64'));
  if (bytes.length > MAX_TYPEFACE_BYTES)
    throw new TypeError(`brand.set: a font file is at most ${MAX_TYPEFACE_BYTES} bytes`);
  const signature = Buffer.from(bytes.subarray(0, 4)).toString('hex');
  const extension = SIGNATURES.find(([magic]) => magic === signature)?.[1];
  if (extension === undefined)
    throw new TypeError('brand.set: a font file is woff2, woff, ttf or otf');
  return { bytes, extension };
}
