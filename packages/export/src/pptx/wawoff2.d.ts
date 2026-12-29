declare module 'wawoff2/decompress.js' {
  /** Unpacks a woff2 file to TrueType or OpenType. */
  export default function decompress(woff2: Uint8Array): Promise<Uint8Array>;
}
