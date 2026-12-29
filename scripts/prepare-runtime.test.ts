import { expect, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { startServer } from '../apps/server/src/server.ts';
import { DEFAULT_SERVER_DECK, VIEWER_PATHS } from '../apps/server/src/shared.ts';
import { buildApplication } from './build-application.ts';
import { STARTER_TEMPLATES, starterTemplateFiles } from './build-templates.ts';
import { requireBunVersion } from './prepare-runtime.ts';

test('the checked-in starter decks match the packaged business-value components', async () => {
  for (const [file, content] of Object.entries(starterTemplateFiles())) {
    expect(await Bun.file(join(import.meta.dir, '../decks/templates', file)).text(), file).toBe(
      content,
    );
  }
});

test('runtime requires a compatible Bun version', () => {
  requireBunVersion('1.4.4', '1.4.4');
  requireBunVersion('1.5.0', '1.4.4');
  expect(() => requireBunVersion('1.4.3', '1.4.4')).toThrow('1.4.4');
  expect(() => requireBunVersion('0.99.0', '1.4.4')).toThrow('1.4.4');
  expect(() => requireBunVersion('invalid', '1.4.4')).toThrow('Invalid Bun');
});

test('the packaged runtime lists the neutral templates and creates a deck from one', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dbx-slides-packaged-'));
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    const bundle = join(root, 'package');
    await buildApplication(bundle, '0.0.0-test', 'a'.repeat(40), true);
    expect((await readdir(join(bundle, 'decks'))).sort()).toEqual(['dbx-tools', 'templates']);
    const files = await readdir(join(bundle, 'decks/templates'), { recursive: true });
    expect(files.some((file) => file.includes('gt-brand'))).toBe(false);
    for (const file of files.filter((name) => name.endsWith('.json')))
      expect(await Bun.file(join(bundle, 'decks/templates', file)).text()).not.toContain(
        'General Translation',
      );
    server = await startServer({
      directory: join(bundle, DEFAULT_SERVER_DECK),
      port: 0,
      fileStorageDir: join(root, 'storage'),
    });
    const { url } = server;
    const action = async (id: string, input: unknown, deck?: string) => {
      const route = new URL(`${VIEWER_PATHS.actions}${id}`, url);
      if (deck) route.searchParams.set('deck', deck);
      const response = await fetch(route, {
        method: 'POST',
        headers: { Origin: url.origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const body = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(200);
      return body;
    };
    const { templates } = await action('template.list', {});
    const ids = templates.map(({ id }: { id: string }) => id);
    expect(ids).toEqual(['blank', ...STARTER_TEMPLATES.map(({ id }) => id).sort()]);
    for (const from of ids) {
      const { deckId } = await action('deck.create', { name: `From ${from}`, from });
      expect(await action('validate.run', {}, deckId)).toMatchObject({ ok: true });
      if (from === 'executive-brief') {
        const image = await sharp({
          create: { width: 80, height: 40, channels: 3, background: '#326DA8' },
        })
          .png()
          .toBuffer();
        const logo = await action(
          'asset.add',
          {
            id: 'test-logo',
            role: 'logo',
            alt: 'Test logo',
            baseRevision: 0,
            file: `data:image/png;base64,${image.toString('base64')}`,
          },
          deckId,
        );
        const footer = { logo: 'picture', assetId: logo.id };
        expect(
          await action('brand.set', { path: '/footer', value: footer, baseRevision: 1 }, deckId),
        ).toMatchObject({ revision: 2 });
        expect(await action('brand.get', {}, deckId)).toMatchObject({ brand: { footer } });
      }
    }
  } finally {
    await server?.stop(true);
    await server?.closeStorage();
    await rm(root, { recursive: true, force: true });
  }
}, 0);
