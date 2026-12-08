import { describe, expect, test } from 'vitest';

import { memoryBlobClient } from './blob-fake.ts';
import { scopedBlobClient } from './blob-scope.ts';

describe('scopedBlobClient', () => {
  test('prefixes every operation and removes the prefix from listings', async () => {
    const base = memoryBlobClient();
    const reggie = scopedBlobClient(base, 'local:reggie.pierce');
    const another = scopedBlobClient(base, 'local:another.user');
    const bytes = new TextEncoder().encode('reggie');

    const put = await reggie.put('decks/first/deck.json', bytes, { overwrite: false });
    expect(put.pathname).toBe('decks/first/deck.json');
    expect((await reggie.head('decks/first/deck.json'))?.pathname).toBe('decks/first/deck.json');
    expect((await reggie.get('decks/first/deck.json'))?.bytes).toEqual(bytes);
    expect((await reggie.list('decks/')).map((entry) => entry.pathname)).toEqual([
      'decks/first/deck.json',
    ]);
    expect(await reggie.folders('decks/')).toEqual(['decks/first/']);
    expect(await reggie.files?.('decks/first/')).toEqual([
      expect.objectContaining({ pathname: 'decks/first/deck.json' }),
    ]);

    expect(await another.list('')).toEqual([]);
    expect((await base.list('')).map((entry) => entry.pathname)).toEqual([
      'users/local%3Areggie.pierce/decks/first/deck.json',
    ]);

    await reggie.del(['decks/first/deck.json']);
    expect(await base.list('')).toEqual([]);
  });

  test('makes each principal one non-overlapping segment and rejects unsafe relative paths', async () => {
    const base = memoryBlobClient();
    const parent = scopedBlobClient(base, 'local:reggie');
    const child = scopedBlobClient(base, 'local:reggie/admin');
    await parent.put('decks/parent/deck.json', new Uint8Array([1]), { overwrite: false });
    await child.put('decks/child/deck.json', new Uint8Array([2]), { overwrite: false });

    expect((await parent.list('')).map((entry) => entry.pathname)).toEqual([
      'decks/parent/deck.json',
    ]);
    expect((await child.list('')).map((entry) => entry.pathname)).toEqual([
      'decks/child/deck.json',
    ]);
    await expect(parent.get('../local%3Areggie%2Fadmin/decks/child/deck.json')).rejects.toThrow(
      'not a safe scoped blob pathname',
    );
    await expect(parent.list('/')).rejects.toThrow('not a safe scoped blob pathname');
    expect(() => scopedBlobClient(base, '')).toThrow('needs a principal id');
  });
});
