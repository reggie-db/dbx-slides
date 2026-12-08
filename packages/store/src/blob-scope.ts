// A principal namespace over BlobClient. The wrapped store keeps its own concurrency and version
// semantics; this adapter only adds and removes one non-overlapping user prefix at the storage
// boundary.
import type { BlobClient, BlobEntry } from './blob-store.ts';
import { isSafeKey } from './seed.ts';

function scopePrefix(principalId: string): string {
  if (principalId === '') throw new TypeError('A blob scope needs a principal id');
  let encoded: string;
  try {
    encoded = encodeURIComponent(principalId);
  } catch {
    throw new TypeError('The blob scope principal id is invalid');
  }
  return `users/${encoded}/`;
}

function relativePath(pathname: string, allowEmpty: boolean): string {
  if (pathname === '' && allowEmpty) return pathname;
  const key = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  if (isSafeKey(key)) return pathname;
  throw new TypeError(`${pathname} is not a safe scoped blob pathname`);
}

function scopedEntry(entry: BlobEntry, prefix: string): BlobEntry {
  if (!entry.pathname.startsWith(prefix)) {
    throw new Error(`Blob client returned ${entry.pathname} outside ${prefix}`);
  }
  return { ...entry, pathname: entry.pathname.slice(prefix.length) };
}

/**
 * Presents one prefix of a BlobClient as an independent store.
 *
 * Callers see and supply ordinary paths such as `decks/example/deck.json`; the underlying client
 * sees `users/<encoded principal id>/decks/example/deck.json`. Conditional writes keep the
 * underlying version token. The principal id is always one encoded path segment, so one principal
 * can never be the prefix of another principal's namespace.
 */
export function scopedBlobClient(base: BlobClient, principalId: string): BlobClient {
  const prefix = scopePrefix(principalId);
  const path = (pathname: string, allowEmpty = false): string =>
    `${prefix}${relativePath(pathname, allowEmpty)}`;
  const entries = (rows: BlobEntry[]): BlobEntry[] =>
    rows.map((entry) => scopedEntry(entry, prefix));
  return {
    async head(pathname, options) {
      const entry = await base.head(path(pathname), options);
      return entry === null ? null : scopedEntry(entry, prefix);
    },
    async get(pathname, options) {
      const found = await base.get(path(pathname), options);
      return found === null
        ? null
        : { entry: scopedEntry(found.entry, prefix), bytes: found.bytes };
    },
    async list(pathname, options) {
      return entries(await base.list(path(pathname, true), options));
    },
    async folders(pathname, options) {
      return (await base.folders(path(pathname, true), options)).map((folder) => {
        if (!folder.startsWith(prefix)) {
          throw new Error(`Blob client returned ${folder} outside ${prefix}`);
        }
        return folder.slice(prefix.length);
      });
    },
    ...(base.files === undefined
      ? {}
      : {
          async files(pathname: string, options?: Parameters<NonNullable<BlobClient['files']>>[1]) {
            return entries(await base.files!(path(pathname, true), options));
          },
        }),
    async put(pathname, bytes, options) {
      return scopedEntry(await base.put(path(pathname), bytes, options), prefix);
    },
    async del(pathnames, options) {
      await base.del(
        pathnames.map((pathname) => path(pathname)),
        options,
      );
    },
  };
}
