// Browser smoke for the direct Bun viewer and editor. All writes stay in disposable folders.
import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect } from '@playwright/test';

import { launchBrowser } from '@turboslide/headless/launch';
import { workedDocument } from '@turboslide/schema/fixtures';
import { startServer } from './src/server.ts';

const lock = new URL('../../.turboslide/e2e.lock', import.meta.url);
await mkdir(new URL('.', lock), { recursive: true });
await mkdir(lock);
let root: string | undefined;
let server: Awaited<ReturnType<typeof startServer>> | undefined;
let launched: Awaited<ReturnType<typeof launchBrowser>> | undefined;
try {
  root = await mkdtemp(join(tmpdir(), 'dbx-slides-viewer-smoke-'));
  const fixture = workedDocument();
  for (const id of ['first', 'second']) {
    const directory = join(root, id);
    await mkdir(join(directory, 'slides'), { recursive: true });
    await writeFile(
      join(directory, 'deck.json'),
      JSON.stringify({
        ...fixture.deck,
        id,
        title: `${id} presentation`,
        assets: {},
        sections: [{ id: 'brand', name: 'Brand', slideIds: ['title', 'thesis'] }],
      }),
    );
    for (const slide of ['title', 'thesis']) {
      await writeFile(
        join(directory, 'slides', `${slide}.json`),
        JSON.stringify(fixture.slides[slide]),
      );
    }
  }

  server = await startServer({
    directory: join(root, 'first'),
    port: 0,
    stateDir: join(root, 'state'),
  });
  launched = await launchBrowser({ probeRenderer: false });
  const page = await launched.browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });

  await page.goto(new URL('/?user=reggie.pierce', server.url).href);
  await page.locator('#viewer').waitFor();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.locator('#sb-title')).toContainText('first presentation');
  await page.setViewportSize({ width: 296, height: 540 });
  const toolbar = page.locator('.toolbar');
  await expect(toolbar).toBeVisible();
  for (const control of ['book', 'theme', 'full', 'help']) {
    const box = await page
      .locator(`[data-mode="${control}"], [data-act="${control}"]`)
      .boundingBox();
    assert(
      box && box.x >= 0 && box.x + box.width <= 296,
      `${control} clipped: ${JSON.stringify(box)}`,
    );
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto(new URL('/editor?deck=first&slide=1&user=reggie.pierce', server.url).href);
  await page.locator('.ts-editor').waitFor();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.locator('.pt-viewer')).toHaveAttribute('data-editor-chrome', 'embedded');
  await expect(page.locator('[data-control="title.home"]')).toHaveCount(0);
  await expect(page.locator('[data-control="title.assist"]')).toHaveCount(0);
  await expect(page.locator('[data-control="title.comments"]')).toHaveCount(0);
  await expect(page.locator('[data-control="share.open"]')).toHaveCount(0);
  await expect(page.locator('[data-control="deck.name"]')).toBeVisible();
  await expect(page.locator('[data-control="menubar.file"]')).toBeVisible();
  await expect(page.locator('[data-control="menubar.insert"]')).toBeVisible();
  await expect(page.locator('[data-control="toolbar"]')).toBeVisible();
  await expect(page.locator('[data-control="toolbar.insertComment"]')).toHaveCount(0);
  await expect(page.locator('.pt-sb')).toBeVisible();
  expect(await page.locator('body').innerText()).not.toContain('Turboslide');

  const sidebarBox = await page.locator('.pt-sb').boundingBox();
  const sidebarToolsBox = await page.locator('.pt-sb-tools').boundingBox();
  assert(
    sidebarBox && sidebarToolsBox && Math.abs(sidebarBox.y - sidebarToolsBox.y) < 2,
    JSON.stringify({ sidebarBox, sidebarToolsBox }),
  );

  const titleBox = await page.locator('[data-control="title.row"]').boundingBox();
  const menuBox = await page.locator('[data-control="menubar"]').boundingBox();
  assert(
    titleBox &&
      menuBox &&
      Math.abs(titleBox.y + titleBox.height / 2 - (menuBox.y + menuBox.height / 2)) < 2,
    JSON.stringify({ titleBox, menuBox }),
  );

  await page.locator('[data-control="deck.name"]').click();
  await page.getByLabel('Presentation title').fill('Renamed directly');
  await page.getByLabel('Presentation title').press('Enter');
  await expect(page.locator('[data-control="deck.name"]')).toContainText('Renamed directly');

  await page.locator('[data-control="menubar.file"]').click();
  await expect(page.locator('[data-control="menu.file.open"]')).toBeVisible();
  await expect(page.locator('[data-control="menu.file.rename"]')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.locator('[data-control="menubar.view"]').click();
  await expect(page.locator('[data-menu-item="view.comments"]')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.locator('[data-control="menubar.insert"]').click();
  await expect(page.locator('[data-menu-item="insert.comment"]')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.locator('.pt-slide [data-run="heading/text"]').click();
  await page.locator('[data-control="toolbar.italic"]').click();
  await expect(page.locator('[data-control="toolbar.undo"]')).toBeEnabled();
  await page.locator('[data-control="toolbar.undo"]').click();
  await expect(page.locator('[data-control="toolbar.redo"]')).toBeEnabled();

  await page.locator('[data-control="menubar.file"]').click();
  await page.locator('[data-control="menu.file.open"]').click();
  await page.locator('[data-control="dialog.open.deck.second"]').click();
  await page.locator('[data-control="dialog.open.ok"]').click();
  await expect(page).toHaveURL(/\/editor\?deck=second.*user=reggie\.pierce/);
  await page.locator('.ts-editor').waitFor();

  await page.locator('[data-control="menubar.file"]').click();
  await page.getByRole('menuitem', { name: 'Download', exact: true }).hover();
  await page.getByRole('menuitem', { name: 'More formats', exact: true }).hover();
  const [bundle] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Turboslide file (.zip)', exact: true }).click(),
  ]);
  assert.equal(bundle.suggestedFilename(), 'second presentation.zip');
  await expect(page.getByRole('status')).toContainText('Saved second presentation.zip');

  const [slideshow] = await Promise.all([
    page.waitForEvent('popup'),
    page.locator('[data-control="present.open"]').click(),
  ]);
  await slideshow.locator('#viewer.is-present').waitFor();
  await expect(slideshow).toHaveURL(/present=1/);
  await expect(slideshow.locator('#stage > .slide.is-on')).toHaveAttribute('data-slide', 'title');
  await slideshow.keyboard.press('ArrowRight');
  await expect(slideshow.locator('#stage > .slide.is-on')).toHaveAttribute('data-slide', 'thesis');
  await slideshow.keyboard.press('ArrowLeft');
  await expect(slideshow.locator('#stage > .slide.is-on')).toHaveAttribute('data-slide', 'title');
  await slideshow.locator('#stagewrap').click({ position: { x: 20, y: 20 } });
  await expect(slideshow.locator('#stage > .slide.is-on')).toHaveAttribute('data-slide', 'thesis');
  await slideshow.close();

  assert.deepEqual(errors, []);
} finally {
  await launched?.browser.close().catch(() => undefined);
  await server?.stop(true).catch(() => undefined);
  await server?.closeStorage().catch(() => undefined);
  if (root !== undefined) await rm(root, { recursive: true, force: true });
  await rm(lock, { recursive: true, force: true });
}
