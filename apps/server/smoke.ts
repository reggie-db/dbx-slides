// Browser smoke for the direct Bun viewer and editor. All writes stay in disposable folders.
import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect } from '@playwright/test';

import { checkPptx } from '@turboslide/export/check';
import { launchBrowser } from '@turboslide/headless/launch';
import { workedDocument } from '@turboslide/schema/fixtures';
import { startServer } from './src/server.ts';
import { VIEWER_PATHS } from './src/shared.ts';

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

  const headerStyleFile = join(root, 'header style.css');
  const headerScriptFile = join(root, 'header script.js');
  await writeFile(headerStyleFile, ':root { --server-header-order: file; }');
  await writeFile(headerScriptFile, 'document.documentElement.dataset.headerOrder += ",file";');
  const headerLiteral = '</ScRiPt><div id="header-breakout">must stay text</div>';
  server = await startServer({
    directory: join(root, 'first'),
    port: 0,
    stateDir: join(root, 'state'),
    headerStyle: [
      ':root { --server-header-order: first; }',
      ':root { --server-header-order: second; }',
    ],
    headerStyleFile: [headerStyleFile],
    headerScript: [
      'document.documentElement.dataset.headerOrder = "first";',
      `document.documentElement.dataset.headerOrder += ",second"; document.documentElement.dataset.headerLiteral = ${JSON.stringify(headerLiteral)}; document.documentElement.dataset.headerBeforeBody = String(document.body === null);`,
    ],
    headerScriptFile: [headerScriptFile],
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
  const expectHeaderContent = async () => {
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-header-order', 'first,second,file');
    await expect(html).toHaveAttribute('data-header-literal', headerLiteral);
    await expect(html).toHaveAttribute('data-header-before-body', 'true');
    await expect(page.locator('#header-breakout')).toHaveCount(0);
    assert.equal(
      await html.evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--server-header-order').trim(),
      ),
      'file',
    );
    assert.equal(
      await page.evaluate(
        () =>
          [...document.querySelectorAll('head > style')].filter((element) =>
            element.textContent.includes('--server-header-order'),
          ).length,
      ),
      3,
    );
  };

  await page.goto(new URL('/?user=reggie.pierce', server.url).href);
  await page.locator('#viewer').waitFor();
  await expectHeaderContent();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.locator('#sb-title')).toContainText('first presentation');
  await page.setViewportSize({ width: 296, height: 540 });
  const toolbar = page.locator('.toolbar');
  await expect(toolbar).toBeVisible();
  for (const control of ['book', 'full', 'download']) {
    const box = await page
      .locator(`[data-mode="${control}"], [data-act="${control}"]`)
      .boundingBox();
    assert(
      box && box.x >= 0 && box.x + box.width <= 296,
      `${control} clipped: ${JSON.stringify(box)}`,
    );
  }
  // Mobile engines may omit iframe fullscreen or reject it under a parent policy.
  // Both cases ask the embedding application to expand, without an unhandled rejection.
  await page.goto(new URL('/?deck=first', server.url).href);
  await page.setContent(
    '<iframe title="Embedded viewer" style="width:100%;height:500px"></iframe>',
  );
  await page.evaluate(() => {
    const frame = document.querySelector('iframe')!;
    frame.src = location.href;
    window.addEventListener('message', (event) => {
      if (
        event.source === document.querySelector('iframe')?.contentWindow &&
        event.origin === location.origin &&
        event.data?.type === 'dbx-slides:fullscreen'
      )
        document.body.dataset.expansion = 'requested';
    });
  });
  const embeddedViewer = page.frameLocator('iframe');
  await embeddedViewer.getByRole('button', { name: 'Fullscreen', exact: true }).waitFor();
  await page.evaluate(() => {
    window.addEventListener('message', (event) => {
      if (event.data?.type === 'dbx-slides:notification')
        document.body.dataset.notes = `${document.body.dataset.notes ?? ''}${event.data.status} `;
    });
    const target = document.querySelector('iframe')!.contentWindow!;
    const tokens = {
      fontFamily: 'Georgia, serif',
      radius: '10px',
      background: 'rgb(9, 8, 7)',
      foreground: 'rgb(240, 241, 242)',
      mutedForeground: 'rgb(160, 161, 162)',
    };
    target.postMessage({ type: 'dbx-slides:theme', theme: 'dark', tokens }, location.origin);
  });
  await expect(embeddedViewer.locator('.toolbar .ib').first()).toHaveCSS(
    'border-top-left-radius',
    '10px',
  );
  await expect(embeddedViewer.locator('body')).toHaveCSS('font-family', 'Georgia, serif');
  await expect(embeddedViewer.locator('body')).toHaveCSS('background-color', 'rgb(9, 8, 7)');
  await expect(embeddedViewer.getByRole('button', { name: 'Export', exact: true })).toHaveCSS(
    'color',
    'rgb(240, 241, 242)',
  );
  await expect(embeddedViewer.locator('.toolbar .count')).toHaveCSS('color', 'rgb(160, 161, 162)');
  await expect(embeddedViewer.locator('#stage')).not.toHaveCSS('background-color', 'rgb(9, 8, 7)');
  let finishExport: () => void = () => undefined;
  const viewerExport = `**${VIEWER_PATHS.actions}export.run?**`;
  await page.route(viewerExport, async (route) => {
    await new Promise<void>((resolve) => {
      finishExport = resolve;
    });
    await route.fulfill({ json: { files: [] } });
  });
  await embeddedViewer.getByRole('button', { name: 'Export', exact: true }).click();
  await embeddedViewer.getByRole('button', { name: 'PDF', exact: true }).click();
  await embeddedViewer.locator('#download-status .spin').waitFor();
  finishExport();
  await expect(embeddedViewer.locator('#download-status')).toHaveText('The download failed');
  await expect(page.locator('body')).not.toHaveAttribute('data-notes', /./);
  await page.evaluate(() =>
    document
      .querySelector('iframe')!
      .contentWindow!.postMessage(
        { type: 'dbx-slides:notifications', mode: 'host' },
        location.origin,
      ),
  );
  await embeddedViewer.getByRole('button', { name: 'PDF', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-notes', 'working ');
  await expect(embeddedViewer.locator('#download-status')).toBeEmpty();
  finishExport();
  await expect(page.locator('body')).toHaveAttribute('data-notes', 'working error ');
  await page.unroute(viewerExport);
  const viewerFrame = page.frames().find((candidate) => candidate.parentFrame() !== null)!;
  for (const [format, label] of [
    ['pptx', 'PowerPoint'],
    ['pdf', 'PDF'],
  ]) {
    const received = page.waitForEvent('download');
    await embeddedViewer.getByRole('button', { name: label, exact: true }).click();
    const download = await received;
    assert(download.suggestedFilename().endsWith(`.${format}`));
    assert.equal(await download.failure(), null);
    const bytes = await readFile((await download.path())!);
    assert.equal(
      bytes.subarray(0, format === 'pdf' ? 4 : 2).toString(),
      format === 'pdf' ? '%PDF' : 'PK',
    );
    await expect(embeddedViewer.locator('#download')).toBeHidden();
    await expect(embeddedViewer.getByRole('link', { name: 'Save the file' })).toHaveCount(0);

    await embeddedViewer.getByRole('button', { name: 'Export', exact: true }).click();
    await viewerFrame.evaluate(() => {
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        HTMLAnchorElement.prototype.click = click;
        throw new Error('Automatic download blocked');
      };
    });
    await embeddedViewer.getByRole('button', { name: label, exact: true }).click();
    const fallback = embeddedViewer.getByRole('link', { name: 'Save the file' });
    await expect(fallback).toBeVisible();
    await expect(fallback).toHaveAttribute('download', new RegExp(`\\.${format}$`));
    const manualReceived = page.waitForEvent('download');
    await fallback.click();
    assert.equal(await (await manualReceived).failure(), null);
    await expect(embeddedViewer.getByRole('button', { name: label, exact: true })).toBeEnabled();
  }
  await viewerFrame.evaluate(() => {
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: undefined,
    });
  });
  await embeddedViewer.getByRole('button', { name: 'Fullscreen', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-expansion', 'requested');
  await page.evaluate(() => {
    delete document.body.dataset.expansion;
  });
  await viewerFrame.evaluate(() => {
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: () => Promise.reject(new Error('Fullscreen denied')),
    });
  });
  await embeddedViewer.getByRole('button', { name: 'Fullscreen', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-expansion', 'requested');
  await page.setViewportSize({ width: 1440, height: 900 });

  let releaseDocument: () => void = () => undefined;
  const documentGate = new Promise<void>((resolve) => {
    releaseDocument = resolve;
  });
  let documentContinued: () => void = () => undefined;
  const documentRequestContinued = new Promise<void>((resolve) => {
    documentContinued = resolve;
  });
  const documentPattern = `**${VIEWER_PATHS.document}?deck=first`;
  await page.route(documentPattern, async (route) => {
    await documentGate;
    await route.continue();
    documentContinued();
  });
  await page.goto(new URL('/editor?deck=first&slide=1&user=reggie.pierce', server.url).href);
  const loading = page.locator('.ts-snackbar[role="status"]');
  await expect(loading).toContainText('Opening presentation…');
  await loading.locator('.ts-snackbar-spinner').waitFor();
  await expect(loading).toHaveCSS('opacity', '1');
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    assert(
      await loading.evaluate(
        (element) =>
          getComputedStyle(element).backgroundColor !==
          getComputedStyle(document.body).backgroundColor,
      ),
      'the floating message must contrast with the page regardless of stylesheet import order',
    );
    for (const width of [1440, 320, 296]) {
      await page.setViewportSize({ width, height: 540 });
      const loadingBox = await loading.boundingBox();
      assert(
        loadingBox && loadingBox.width < 240 && loadingBox.height <= 42,
        `loading should be a compact floating message: ${JSON.stringify(loadingBox)}`,
      );
      assert(
        loadingBox.x >= 0 && loadingBox.x + loadingBox.width <= width,
        `loading message clipped: ${JSON.stringify(loadingBox)}`,
      );
    }
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(
    await loading
      .locator('.ts-snackbar-spinner')
      .evaluate((element) => getComputedStyle(element).animationName),
    'none',
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  releaseDocument();
  await documentRequestContinued;
  await page.unroute(documentPattern);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.ts-editor').waitFor();
  await expectHeaderContent();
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
  await expect(page.locator('[data-control="menu.file.importSlides"]')).toHaveCount(1);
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

  await page.locator('[data-control="menubar.file"]').click();
  await page.getByRole('menuitem', { name: 'Download', exact: true }).hover();
  await page.getByRole('menuitem', { name: 'More formats', exact: true }).hover();
  const [htmlDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Web page (.html)', exact: true }).click(),
  ]);
  assert.equal(htmlDownload.suggestedFilename(), 'second presentation.html');
  const htmlPath = join(root, 'downloaded.html');
  await htmlDownload.saveAs(htmlPath);
  assert((await readFile(htmlPath, 'utf8')).includes('data-slide="title"'));
  await expect(page.getByRole('status')).toContainText('Saved second presentation.html');

  await page.locator('[data-control="menubar.file"]').click();
  await page.getByRole('menuitem', { name: 'Download', exact: true }).hover();
  const [powerPoint, exportRequest] = await Promise.all([
    page.waitForEvent('download', { timeout: 240_000 }),
    page.waitForRequest((request) => request.url().includes(`${VIEWER_PATHS.actions}export.run`)),
    page.getByRole('menuitem', { name: 'Microsoft PowerPoint (.pptx)', exact: true }).click(),
  ]);
  assert.equal(exportRequest.postDataJSON().mode, 'native');
  assert.equal(powerPoint.suggestedFilename(), 'second presentation.pptx');
  const powerPointPath = join(root, 'downloaded.pptx');
  await powerPoint.saveAs(powerPointPath);
  const checkedPptx = await checkPptx(powerPointPath, { quickLook: false });
  assert.equal(checkedPptx.valid, true, JSON.stringify(checkedPptx.issues));
  assert.equal(checkedPptx.slides, 2);
  assert(
    checkedPptx.shapes >= checkedPptx.slides * 4,
    `expected editable shapes, got ${checkedPptx.shapes} across ${checkedPptx.slides} slides`,
  );
  await expect(page.getByRole('status')).toContainText('Saved second presentation.pptx');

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

  const embedded = await startServer({
    directory: join(root, 'first'),
    port: 0,
    stateDir: join(root, 'parent-files-state'),
    disableFileActions: true,
  });
  try {
    const parent = await launched.browser.newPage({ viewport: { width: 1440, height: 900 } });
    await parent.goto(new URL('/?deck=first&user=embedded@example.com', embedded.url).href);
    const frameUrl = new URL('/editor?deck=first&user=embedded@example.com', embedded.url).href;
    await parent.evaluate((src) => {
      (window as typeof window & { bridgeScope?: Promise<Record<string, string>> }).bridgeScope =
        new Promise((resolve) => {
          const listener = (event: MessageEvent) => {
            if (event.data?.channel !== 'dbx-slides' || event.data?.type !== 'ready') return;
            window.removeEventListener('message', listener);
            resolve(event.data.scope);
          };
          window.addEventListener('message', listener);
        });
      const iframe = document.createElement('iframe');
      iframe.src = src;
      iframe.title = 'Embedded editor';
      iframe.style.cssText = 'position:fixed;inset:0;width:1200px;height:800px';
      document.body.append(iframe);
    }, frameUrl);
    const frame = parent.frameLocator('iframe[title="Embedded editor"]');
    await frame.locator('.ts-editor').waitFor();
    await expect(frame.locator('[data-control="deck.name"]')).toHaveCount(0);
    await frame.locator('[data-control="menubar.file"]').click();
    await expect(frame.locator('[data-control="menu.file.open"]')).toHaveCount(0);
    await expect(frame.locator('[data-control="menu.file.rename"]')).toHaveCount(0);
    await expect(frame.getByRole('menuitem', { name: 'Download', exact: true })).toBeVisible();
    assert(
      await frame.locator('body').evaluate((body) => {
        const event = new KeyboardEvent('keydown', {
          key: 'o',
          metaKey: true,
          bubbles: true,
          cancelable: true,
        });
        body.dispatchEvent(event);
        return event.defaultPrevented;
      }),
      'the hidden Open shortcut must not invoke the browser file picker',
    );
    await expect(frame.locator('[data-control="menu.file.importSlides"]')).toHaveCount(1);
    await frame.locator('[data-control="menubar.file"]').click();
    await frame.locator('[data-control="menubar.insert"]').click();
    await expect(frame.locator('[data-menu-item="insert.image.upload"]')).toHaveCount(0);
    await expect(frame.locator('[data-menu-item="insert.textBox"]')).toBeVisible();
    await frame.locator('[data-control="menubar.insert"]').click();
    await frame.locator('.pt-slide [data-run="heading/text"]').click();
    await frame.locator('[data-control="toolbar.italic"]').click();
    await expect(frame.locator('[data-control="toolbar.undo"]')).toBeEnabled();
    const bridgeReply = await parent.evaluate(async () => {
      const iframe = document.querySelector('iframe')!;
      const scope = await (
        window as typeof window & { bridgeScope: Promise<Record<string, string>> }
      ).bridgeScope;
      return await new Promise((resolve) => {
        const listener = (event: MessageEvent) => {
          if (event.data?.id !== 'ready-to-leave') return;
          window.removeEventListener('message', listener);
          resolve(event.data);
        };
        window.addEventListener('message', listener);
        iframe.contentWindow!.postMessage(
          {
            channel: 'dbx-slides',
            version: 1,
            type: 'request',
            id: 'ready-to-leave',
            method: 'prepare-navigation',
            scope,
          },
          location.origin,
        );
      });
    });
    assert.deepEqual(
      {
        type: (bridgeReply as { type: string }).type,
        status: (bridgeReply as { status: string }).status,
      },
      { type: 'response', status: 'ok' },
    );

    // Appearance and notifications the parent hands to the frame.
    await parent.evaluate(() => {
      const received: unknown[] = [];
      Object.assign(window, { notifications: received });
      window.addEventListener('message', (event) => {
        if (String(event.data?.type).startsWith('dbx-slides:notification'))
          received.push(event.data);
      });
      const target = document.querySelector('iframe')!.contentWindow!;
      target.postMessage(
        {
          type: 'dbx-slides:theme',
          theme: 'light',
          tokens: {
            fontFamily: 'Georgia, serif',
            radius: '10px',
            primary: 'rgb(255, 54, 33)',
            primaryForeground: 'rgb(255, 255, 254)',
            notificationBackground: 'rgb(1, 2, 3)',
            foreground: 'rgb(17, 24, 39)',
            mutedForeground: 'rgb(100, 116, 139)',
            monoFontFamily: 'var(--host-only)',
          },
        },
        location.origin,
      );
    });
    const presentButton = frame.locator('.ts-title-slideshow');
    await expect(presentButton).toHaveCSS('background-color', 'rgb(255, 54, 33)');
    await expect(presentButton).toHaveCSS('border-top-left-radius', '10px');
    await expect(frame.locator('[data-control="menubar.file"]')).toHaveCSS(
      'font-family',
      'Georgia, serif',
    );
    await expect(frame.locator('body')).toHaveCSS('color', 'rgb(17, 24, 39)');
    await expect(frame.locator('[data-control="menubar.file"]')).toHaveCSS(
      'color',
      'rgb(17, 24, 39)',
    );
    await expect(frame.locator('.ts-tb-zoom-field')).toHaveCSS('color', 'rgb(17, 24, 39)');
    assert.equal(
      await frame
        .locator('.pt-filter input')
        .evaluate((element) => getComputedStyle(element, '::placeholder').color),
      'rgb(100, 116, 139)',
    );
    assert(
      !(
        await frame
          .locator('.pt-slide [data-run="heading/text"]')
          .first()
          .evaluate((element) => getComputedStyle(element).fontFamily)
      ).includes('Georgia'),
      'the slides must keep their own typeface',
    );

    const downloadPdf = async () => {
      await frame.locator('[data-control="menubar.file"]').click();
      await frame.getByRole('menuitem', { name: 'Download', exact: true }).hover();
      await frame.getByRole('menuitem', { name: 'PDF Document (.pdf)', exact: true }).click();
    };
    const plate = frame.locator('[data-control="snackbar"]');
    let respond: () => void = () => undefined;
    const exportPattern = `**${VIEWER_PATHS.actions}export.run?**`;
    await parent.route(exportPattern, async (route) => {
      await new Promise<void>((resolve) => {
        respond = resolve;
      });
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'The renderer stopped' } }),
      });
    });
    await downloadPdf();
    await expect(plate).toContainText('Preparing your PDF');
    await plate.locator('.ts-snackbar-spinner').waitFor();
    await expect(plate).toHaveCSS('background-color', 'rgb(1, 2, 3)');
    // Longer than the hold of an ordinary message.
    await parent.waitForTimeout(5_500);
    await expect(plate).toContainText('Preparing your PDF');
    if (process.env.SMOKE_SCREENSHOT)
      await parent.screenshot({ path: process.env.SMOKE_SCREENSHOT });
    respond();
    await expect(frame.getByRole('alert')).toContainText('The renderer stopped');
    await plate.getByRole('button', { name: 'Dismiss' }).click();

    const notifications = () =>
      parent.evaluate(
        () =>
          (
            window as typeof window & {
              notifications: { type: string; id: string; status?: string; text?: string }[];
            }
          ).notifications,
      );
    assert.deepEqual(await notifications(), [], 'the default mode sends nothing');
    await parent.evaluate(() =>
      document
        .querySelector('iframe')!
        .contentWindow!.postMessage(
          { type: 'dbx-slides:notifications', mode: 'host' },
          location.origin,
        ),
    );
    await downloadPdf();
    await expect.poll(async () => (await notifications()).at(-1)?.status).toBe('working');
    await expect(frame.locator('.ts-snackbar.is-on')).toHaveCount(0);
    respond();
    await expect
      .poll(async () => (await notifications()).filter((event) => event.status === 'error').length)
      .toBe(1);
    await parent.unroute(exportPattern);
    await Promise.all([parent.waitForEvent('download', { timeout: 240_000 }), downloadPdf()]);
    await expect
      .poll(async () => (await notifications()).some((event) => event.status === 'success'))
      .toBe(true);
    const events = await notifications();
    const saved = events.find((event) => event.status === 'success');
    const working = events.find((event) => event.id === saved?.id);
    // The success also clears the failure the earlier export left standing.
    const failure = events.find((event) => event.status === 'error');
    assert(
      events.some(
        (event) => event.type === 'dbx-slides:notification-dismiss' && event.id === failure?.id,
      ),
    );
    assert.equal(working?.status, 'working');
    assert.match(saved?.text ?? '', /^Saved .*\.pdf$/);
    await parent.close();
  } finally {
    await embedded.stop(true);
    await embedded.closeStorage();
  }

  // The failure is deliberate. Keep it on a fresh page so its expected HTTP error does not
  // weaken the successful editor's console and response checks.
  await page.close();
  const statusPage = await launched.browser.newPage({ viewport: { width: 320, height: 568 } });
  statusPage.on('pageerror', (error) => errors.push(error.message));
  const openingError =
    'The presentation could not be opened. Check your connection and try again. ' +
    'request-id-without-spaces-'.repeat(6);
  await statusPage.route(documentPattern, (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: { message: openingError } }),
    }),
  );
  await statusPage.goto(new URL('/editor?deck=first', server.url).href);
  const alert = statusPage.getByRole('alert');
  await expect(alert).toContainText(openingError);
  const errorBox = await alert.boundingBox();
  assert(errorBox && errorBox.x >= 0 && errorBox.x + errorBox.width <= 320);
  assert(errorBox.height <= 100, `error message is too tall: ${JSON.stringify(errorBox)}`);
  assert(
    await alert
      .locator('.ts-snackbar-text')
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
    'long error identifiers must wrap rather than clip the message or its Retry button',
  );
  assert(
    await alert
      .locator('.ts-snackbar-text')
      .evaluate((element) => element.scrollHeight > element.clientHeight),
    'long error details must remain available by scrolling inside the plate',
  );
  const details = alert.locator('.ts-snackbar-text');
  await details.focus();
  await details.press('End');
  await expect
    .poll(() =>
      details.evaluate(
        (element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1,
      ),
    )
    .toBe(true);
  await expect(statusPage.getByRole('button', { name: 'Retry', exact: true })).toBeInViewport();
  await statusPage.unroute(documentPattern);
  await statusPage.getByRole('button', { name: 'Retry', exact: true }).click();
  await statusPage.locator('.ts-editor').waitFor();
  await expect(statusPage.locator('.ts-snackbar.is-on')).toHaveCount(0);
  await statusPage.close();

  assert.deepEqual(errors, []);
} finally {
  await launched?.browser.close().catch(() => undefined);
  await server?.stop(true).catch(() => undefined);
  await server?.closeStorage().catch(() => undefined);
  if (root !== undefined) await rm(root, { recursive: true, force: true });
  await rm(lock, { recursive: true, force: true });
}
