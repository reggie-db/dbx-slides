import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Release launchers supply prebuilt browser assets. Source development builds them on demand. */
import { EMBEDDED_RUNTIME_ENV } from '@dbx-tools/slides/options';

export const BROWSER_ASSETS_VARIABLE = EMBEDDED_RUNTIME_ENV.browserAssets;
export const EDITOR_ASSETS = ['editor.js', 'editor.css'] as const;
export const VIEWER_RUNTIME_FILE = 'runtime.js';
export const BRAND_CSS_FILE = 'brand.css';

export async function buildEditorAssets(outdir?: string): Promise<Map<string, Blob>> {
  const result = await Bun.build({
    entrypoints: [new URL('./editor.tsx', import.meta.url).pathname],
    ...(outdir ? { outdir } : {}),
    target: 'browser',
    format: 'esm',
    splitting: false,
    minify: true,
    sourcemap: 'none',
  });
  if (!result.success) {
    throw new Error(`Cannot bundle the editor:\n${result.logs.map(String).join('\n')}`);
  }
  return new Map(result.outputs.map((output) => [`/${output.path.split('/').pop()}`, output]));
}

export async function browserBundles(): Promise<Map<string, Blob>> {
  const directory = process.env[BROWSER_ASSETS_VARIABLE];
  if (!directory) return buildEditorAssets();
  // A release never falls back to compilation or requires the source checkout.
  return new Map(
    EDITOR_ASSETS.map((name) => [
      `/${name}`,
      new Blob([readFileSync(join(directory, name))], {
        type: name.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8',
      }),
    ]),
  );
}

export function editorBrandCss(): string {
  const directory = process.env[BROWSER_ASSETS_VARIABLE];
  return readFileSync(
    directory
      ? join(directory, BRAND_CSS_FILE)
      : new URL(import.meta.resolve('@turboslide/chrome/brand.css')),
    'utf8',
  );
}

export function viewerRuntime(): string {
  const directory = process.env[BROWSER_ASSETS_VARIABLE];
  if (directory) return readFileSync(join(directory, VIEWER_RUNTIME_FILE), 'utf8');
  return new Bun.Transpiler({ loader: 'ts', target: 'browser' }).transformSync(
    readFileSync(new URL(import.meta.resolve('@turboslide/viewer/standalone/runtime.ts')), 'utf8'),
  );
}
