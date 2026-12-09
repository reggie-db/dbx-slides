import { EventEmitter } from 'node:events';

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { fileUrl, sheetDocument } from './document.ts';
import {
  CHROMIUM_1217_PATH,
  INSTALL_BROWSER_ENV,
  LAUNCH_ARGS,
  SPARTICUZ_PRODUCT,
  defaultBackend,
  isServerless,
  rendererString,
  prepareExecutable,
  resolveExecutable,
  sparticuzExtraArgs,
  strictWebSecurity,
  sparticuzInflatedPath,
} from './launch.ts';
import { renderImageName, relativeImageRef } from './record.ts';
import { contactSheetDocument, sheetWidth } from './sheet.ts';

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn }));

beforeEach(() => spawn.mockReset());

describe('launch configuration', () => {
  test("the flag sets are the specification's (SPEC 5.3)", () => {
    expect([...LAUNCH_ARGS['angle-metal']]).toEqual([
      '--use-gl=angle',
      '--use-angle=metal',
      '--ignore-gpu-blocklist',
    ]);
    expect([...LAUNCH_ARGS.swiftshader]).toEqual([
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ]);
  });

  test('the backend follows the platform unless forced', () => {
    expect(defaultBackend({}, 'darwin')).toBe('angle-metal');
    expect(defaultBackend({}, 'linux')).toBe('swiftshader');
    expect(defaultBackend({ TURBOSLIDE_GPU: 'swiftshader' }, 'darwin')).toBe('swiftshader');
  });

  test('TURBOSLIDE_CHROME wins over the chromium-1217 build and the playwright default', () => {
    expect(resolveExecutable({ TURBOSLIDE_CHROME: '/x/chrome' })).toEqual({
      path: '/x/chrome',
      source: 'env',
    });
    expect(resolveExecutable({}, { exists: (path) => path === CHROMIUM_1217_PATH })).toEqual({
      path: CHROMIUM_1217_PATH,
      source: 'chromium-1217',
    });
  });

  test('the word sparticuz, or a function with nothing else on disk, selects the serverless binary', () => {
    const nothing = { exists: () => false, playwrightPath: () => '/pw/chrome' };
    expect(resolveExecutable({ TURBOSLIDE_CHROME: 'sparticuz' }, nothing)).toEqual({
      path: sparticuzInflatedPath(),
      source: 'sparticuz',
    });
    // Discovery leaves the missing path observable, without installing anything.
    expect(resolveExecutable({}, nothing)).toEqual({ path: '/pw/chrome', source: 'playwright' });
    expect(resolveExecutable({ VERCEL: '1' }, nothing).source).toBe('sparticuz');
    expect(resolveExecutable({ AWS_LAMBDA_FUNCTION_NAME: 'studio' }, nothing).source).toBe(
      'sparticuz',
    );
    // a binary on disk wins over the serverless fallback, in the documented order
    expect(
      resolveExecutable(
        { VERCEL: '1' },
        { exists: (p) => p === '/pw/chrome', playwrightPath: () => '/pw/chrome' },
      ),
    ).toEqual({ path: '/pw/chrome', source: 'playwright' });
    expect(
      resolveExecutable(
        { VERCEL: '1' },
        { exists: (path) => path === CHROMIUM_1217_PATH, playwrightPath: () => '/pw' },
      ).source,
    ).toBe('chromium-1217');
    expect(resolveExecutable({ VERCEL: '1', TURBOSLIDE_CHROME: '/x/chrome' }, nothing)).toEqual({
      path: '/x/chrome',
      source: 'env',
    });
    expect(isServerless({})).toBe(false);
    expect(isServerless({ VERCEL: '1' })).toBe(true);
    expect(sparticuzInflatedPath('/tmp')).toBe('/tmp/chromium');
  });

  test.each([
    ['darwin', '/Applications/Chromium.app/Contents/MacOS/Chromium'],
    ['darwin', '/home/test/Applications/Chromium.app/Contents/MacOS/Chromium'],
    ['linux', '/usr/bin/chromium'],
    ['linux', '/snap/bin/chromium'],
    ['win32', 'C:\\Users\\test\\AppData\\Local\\Chromium\\Application\\chrome.exe'],
  ] as const)('detects installed Chromium on %s at %s', (platform, path) => {
    expect(
      resolveExecutable(
        { LOCALAPPDATA: 'C:\\Users\\test\\AppData\\Local' },
        { platform, home: '/home/test', exists: (candidate) => candidate === path },
      ),
    ).toEqual({ path, source: 'chromium' });
  });

  test('system Chromium wins over cached Chromium and Google Chrome', () => {
    const paths = new Set(['/tools/chromium', '/tools/google-chrome', '/pw/chrome']);
    expect(
      resolveExecutable(
        { PATH: '/tools' },
        {
          platform: 'linux',
          exists: (path) => paths.has(path),
          playwrightPath: () => '/pw/chrome',
        },
      ),
    ).toEqual({ path: '/tools/chromium', source: 'chromium' });
  });

  test.each([
    ['darwin', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    ['darwin', '/home/test/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    ['linux', '/opt/google/chrome/chrome'],
    ['win32', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'],
  ] as const)('falls back to installed Google Chrome on %s at %s', (platform, path) => {
    expect(
      resolveExecutable(
        { ProgramFiles: 'C:\\Program Files' },
        { platform, home: '/home/test', exists: (candidate) => candidate === path },
      ),
    ).toEqual({ path, source: 'chrome' });
  });

  test('finds Chromium and Chrome on PATH, including quoted Windows entries', () => {
    for (const [platform, PATH, path, source] of [
      ['linux', '/empty:/custom/bin', '/custom/bin/chromium-browser', 'chromium'],
      ['linux', '/empty:/custom/bin', '/custom/bin/google-chrome-stable', 'chrome'],
      ['win32', 'C:\\empty;"C:\\Browser Tools"', 'C:\\Browser Tools\\chromium.exe', 'chromium'],
      ['win32', 'C:\\empty;"C:\\Browser Tools"', 'C:\\Browser Tools\\chrome.exe', 'chrome'],
    ] as const) {
      expect(
        resolveExecutable({ PATH }, { platform, exists: (candidate) => candidate === path }),
      ).toEqual({ path, source });
    }
  });

  test('cached Chromium wins over Chrome and system browsers win over serverless extraction', () => {
    const paths = new Set(['/tools/google-chrome', '/pw/chrome']);
    expect(
      resolveExecutable(
        { PATH: '/tools', VERCEL: '1' },
        {
          platform: 'linux',
          exists: (path) => paths.has(path),
          playwrightPath: () => '/pw/chrome',
        },
      ),
    ).toEqual({ path: '/pw/chrome', source: 'playwright' });
    paths.delete('/pw/chrome');
    expect(
      resolveExecutable(
        { PATH: '/tools', VERCEL: '1' },
        {
          platform: 'linux',
          exists: (path) => paths.has(path),
          playwrightPath: () => '/pw/chrome',
        },
      ),
    ).toEqual({ path: '/tools/google-chrome', source: 'chrome' });
  });

  test('the sparticuz switches are merged without the conflicts (docs/hosting-chromium.md)', () => {
    // chromium.args of @sparticuz/chromium 147.0.2, graphics mode on
    const args = [
      '--ash-no-nudges',
      '--disable-domain-reliability',
      '--disable-print-preview',
      '--disk-cache-size=33554432',
      '--no-default-browser-check',
      '--no-pings',
      '--single-process',
      '--font-render-hinting=none',
      '--disable-features=AudioServiceOutOfProcess,IsolateOrigins,site-per-process',
      '--enable-features=SharedArrayBuffer',
      '--ignore-gpu-blocklist',
      '--in-process-gpu',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--allow-running-insecure-content',
      '--disable-setuid-sandbox',
      '--disable-site-isolation-trials',
      '--disable-web-security',
      "--headless='shell'",
      '--no-sandbox',
      '--no-zygote',
    ];
    const extra = sparticuzExtraArgs(args);
    expect(extra).toEqual([
      '--ash-no-nudges',
      '--disable-domain-reliability',
      '--disable-print-preview',
      '--disk-cache-size=33554432',
      '--no-default-browser-check',
      '--no-pings',
      '--single-process',
      '--font-render-hinting=none',
      '--ignore-gpu-blocklist',
      '--in-process-gpu',
      '--allow-running-insecure-content',
      '--disable-setuid-sandbox',
      '--disable-site-isolation-trials',
      '--disable-web-security',
      '--no-zygote',
    ]);
    // TURBOSLIDE_WEB_SECURITY=strict drops the two switches that relax the browser (SPEC-3 8.10)
    const strict = sparticuzExtraArgs(args, { strictWebSecurity: true });
    expect(strict).not.toContain('--disable-web-security');
    expect(strict).not.toContain('--allow-running-insecure-content');
    expect(strict).toContain('--single-process');
    expect(strictWebSecurity({})).toBe(false);
    expect(strictWebSecurity({ TURBOSLIDE_WEB_SECURITY: 'strict' })).toBe(true);
    // the merged list carries the SwiftShader set exactly once and never a second --headless
    const merged = [...LAUNCH_ARGS.swiftshader, ...extra];
    expect(merged.filter((a) => a.startsWith('--use-angle'))).toEqual(['--use-angle=swiftshader']);
    expect(merged.some((a) => a.startsWith('--headless'))).toBe(false);
    expect(merged.some((a) => a.startsWith('--enable-features'))).toBe(false);
  });

  test('the renderer string names the product, the backend and the device', () => {
    expect(
      rendererString(
        '147.0.7727.15',
        'ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max, Unspecified Version)',
        'angle-metal',
      ),
    ).toBe('Chrome for Testing 147.0.7727.15, ANGLE Metal, Apple M5 Max');
    expect(
      rendererString(
        '147.0.7727.15',
        'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0)), SwiftShader driver)',
        'swiftshader',
      ),
    ).toContain('SwiftShader');
    expect(rendererString('151.0.1', null, 'swiftshader')).toBe(
      'Chrome for Testing 151.0.1, SwiftShader, no WebGL',
    );
    // the serverless binary is named for what it is (SPEC 5.3 deviation, docs/hosting-chromium.md)
    expect(
      rendererString(
        '147.0.7727.0',
        'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0)), SwiftShader driver)',
        'swiftshader',
        SPARTICUZ_PRODUCT,
      ),
    ).toMatch(/^chrome-headless-shell 147\.0\.7727\.0, SwiftShader, /);
  });
});

describe('browser installation policy', () => {
  const missing = {
    platform: 'linux' as const,
    exists: () => false,
    playwrightPath: () => '/pw/chrome',
  };

  test.each([undefined, '', 'false', '0', '1', 'yes', 'TRUE'])(
    'does not install with opt-in %s',
    async (value) => {
      const env = value === undefined ? {} : { [INSTALL_BROWSER_ENV]: value };
      await expect(prepareExecutable(env, missing)).rejects.toThrow(`${INSTALL_BROWSER_ENV}=true`);
      expect(spawn).not.toHaveBeenCalled();
    },
  );

  test('does not extract serverless Chromium without opt-in', async () => {
    await expect(prepareExecutable({ VERCEL: '1' }, missing)).rejects.toThrow(
      `${INSTALL_BROWSER_ENV}=true`,
    );
    await expect(prepareExecutable({ TURBOSLIDE_CHROME: 'sparticuz' }, missing)).rejects.toThrow(
      `${INSTALL_BROWSER_ENV}=true`,
    );
    expect(spawn).not.toHaveBeenCalled();
  });

  test('an explicit false option overrides the environment opt-in', async () => {
    await expect(
      prepareExecutable({ [INSTALL_BROWSER_ENV]: 'true' }, { ...missing, installBrowser: false }),
    ).rejects.toThrow('No installed Chromium');
    expect(spawn).not.toHaveBeenCalled();
  });

  test.each(['chromium', 'google-chrome'] as const)(
    'reuses installed %s even when installation is permitted',
    async (name) => {
      const executable = `/tools/${name}`;
      const prepared = await prepareExecutable(
        { PATH: '/tools', [INSTALL_BROWSER_ENV]: 'true' },
        { ...missing, exists: (path) => path === executable },
      );
      expect(prepared.path).toBe(executable);
      expect(prepared.product).toBe(name === 'chromium' ? 'Chromium' : 'Google Chrome');
      expect(spawn).not.toHaveBeenCalled();
    },
  );

  test('a broken explicit override fails without installing or falling back', async () => {
    await expect(
      prepareExecutable(
        { TURBOSLIDE_CHROME: '/broken/chrome', [INSTALL_BROWSER_ENV]: 'true' },
        missing,
      ),
    ).rejects.toThrow('TURBOSLIDE_CHROME is not an executable file');
    expect(spawn).not.toHaveBeenCalled();
  });

  test.each(['environment', 'option'] as const)(
    'installs only when missing and allowed by the %s',
    async (optIn) => {
      let installed = false;
      const child = new EventEmitter();
      spawn.mockReturnValue(child);
      const env = {
        ...(optIn === 'environment' ? { [INSTALL_BROWSER_ENV]: 'true' } : {}),
        PLAYWRIGHT_DOWNLOAD_HOST: 'https://browser-mirror.example.test',
      };
      const pending = prepareExecutable(env, {
        ...missing,
        ...(optIn === 'option' ? { installBrowser: true } : {}),
        exists: (path) => installed && path === '/pw/chrome',
      });
      installed = true;
      child.emit('close', 0, null);
      const prepared = await pending;
      expect(prepared).toMatchObject({ path: '/pw/chrome', source: 'playwright' });
      expect(spawn).toHaveBeenCalledExactlyOnceWith(
        process.execPath,
        [
          expect.stringMatching(/playwright-core[/\\]cli\.js$/),
          'install',
          '--no-shell',
          'chromium',
        ],
        { env, stdio: ['ignore', 'inherit', 'inherit'] },
      );
    },
  );

  test.each(['exit', 'signal', 'error', 'missing executable'] as const)(
    'reports installation failure: %s',
    async (failure) => {
      const child = new EventEmitter();
      spawn.mockReturnValue(child);
      const assertion = expect(
        prepareExecutable({}, { ...missing, installBrowser: true }),
      ).rejects.toThrow(
        failure === 'error'
          ? 'spawn failed'
          : failure === 'missing executable'
            ? 'produced no executable'
            : 'Chromium installation failed',
      );
      if (failure === 'error') child.emit('error', new Error('spawn failed'));
      else child.emit('close', failure === 'exit' ? 1 : failure === 'signal' ? null : 0, 'SIGTERM');
      await assertion;
    },
  );
});

describe('documents and names', () => {
  test('the sheet document stamps the theme on the root and inlines styles in order', () => {
    const html = sheetDocument({
      theme: 'dark',
      body: '<div class="ts-sheet" data-theme="dark"></div>',
      styles: ['a{}', 'b{}'],
      base: 'file:///deck/',
    });
    expect(html).toContain('<html lang="en" data-theme="dark">');
    expect(html.indexOf('a{}')).toBeLessThan(html.indexOf('b{}'));
    expect(html).toContain('<base href="file:///deck/">');
    expect(html).toContain('color-scheme: dark');
  });

  test('file URLs and image names', () => {
    expect(fileUrl('/tmp/x', true).endsWith('/')).toBe(true);
    expect(renderImageName(3, 'thesis', 'light')).toBe('03-thesis-light.png');
    expect(renderImageName(85, 'closing', 'dark', 2)).toBe('85-closing-dark@2x.png');
    expect(relativeImageRef('/out', '/out/01-a-light.png')).toBe('01-a-light.png');
    expect(relativeImageRef('/out', '/elsewhere/01-a-light.png')).toBe('/elsewhere/01-a-light.png');
  });

  test('the contact sheet groups cells under section labels with overlays', () => {
    const html = contactSheetDocument(
      [
        { slideId: 'opener-brand', n: 1, section: 'Brand', image: '/r/01.png' },
        { slideId: 'title', n: 2, section: 'Brand', image: '/r/02.png' },
        { slideId: 'opener-website', n: 3, section: 'Website', image: '/r/03.png' },
      ],
      {
        theme: 'light',
        cols: 4,
        thumb: 480,
        numbered: true,
        overlay: 'lint',
        findings: [
          { slideId: 'title', rule: 'sheet/overflow', severity: 3, box: [1500, 800, 200, 120] },
        ],
      },
    );
    expect(html.match(/class="label"/g)?.length).toBe(2);
    expect(html.match(/class="cell"/g)?.length).toBe(3);
    expect(html).toContain('class="ov s3"');
    expect(html).toContain('sheet/overflow');
    expect(sheetWidth(4, 480)).toBe(32 * 2 + 4 * 480 + 3 * 24);
  });
});
