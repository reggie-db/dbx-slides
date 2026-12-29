import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

import type { Dispatcher } from '@turboslide/agent/dispatch';
import { sheetPaths } from '@turboslide/headless/sheet';
import type { SheetMap } from '@turboslide/headless/sheet';
import type { RenderRecord } from '@turboslide/schema/render';

import { runActionCommand, slideIdsArgv } from './action-command.ts';
import type { ActionCommandEnv, SlideIds } from './action-command.ts';
import { render } from './commands/render.ts';
import { sheet } from './commands/sheet.ts';
import type { CommandContext } from './context.ts';
import { readJson, readRenderRecords, resolveOut } from './deck-files.ts';

export type RenderTheme = 'light' | 'dark';

export type RenderActionEnv = ActionCommandEnv & {
  dir: string;
  derived: string;
  /** Refresh a hosted mirror before a render. A host that sets it ignores the caller's `out` path. */
  prepareHosted?: () => Promise<void>;
};

export function renderDir(env: RenderActionEnv): string {
  return join(env.derived, 'render');
}

export function renderRecords(env: RenderActionEnv): RenderRecord[] {
  return readRenderRecords(join(renderDir(env), 'render.json'));
}

export function registerRenderActions(dispatcher: Dispatcher, env: RenderActionEnv): void {
  dispatcher.register('render.slide', async (input) => {
    const {
      slideIds,
      themes = ['light', 'dark'],
      scale = 1,
      format = 'png',
      out,
    } = input as {
      slideIds: SlideIds;
      themes?: RenderTheme[];
      scale?: 1 | 2;
      format?: 'png' | 'jpg';
      out?: string;
    };
    await env.prepareHosted?.();
    const fallback = renderDir(env);
    const outDir =
      out === undefined || env.prepareHosted ? fallback : resolveOut(env.cwd, out, fallback);
    // A hosted deck changes only through revisioned writes, and every caller shares one directory.
    const command = (ctx: CommandContext) =>
      render(ctx, { keepRevision: env.prepareHosted !== undefined });
    const { result } = await runActionCommand(env, command, [
      ...slideIdsArgv(slideIds),
      '--deck',
      env.dir,
      '--theme',
      themes.join(','),
      '--scale',
      String(scale),
      '--format',
      format,
      '--out',
      outDir,
    ]);
    const records = Array.isArray(result) ? (result as RenderRecord[]) : [];
    return {
      records,
      images: records.map((record) =>
        isAbsolute(record.image) ? record.image : resolve(outDir, record.image),
      ),
    };
  });

  dispatcher.register('render.sheet', async (input) => {
    const { slideIds, themes, cols, thumb, numbered, overlay, out } = input as {
      slideIds: SlideIds;
      themes?: RenderTheme[];
      cols?: number;
      thumb?: number;
      numbered?: boolean;
      overlay?: 'lint' | 'plate';
      out?: string;
    };
    const outDir = join(env.derived, 'sheet');
    const argv = [
      ...slideIdsArgv(slideIds),
      '--deck',
      env.dir,
      '--render',
      renderDir(env),
      '--out',
      out === undefined || env.prepareHosted ? outDir : resolveOut(env.cwd, out, outDir),
    ];
    if (themes !== undefined) argv.push('--theme', themes.join(','));
    if (cols !== undefined) argv.push('--cols', String(cols));
    if (thumb !== undefined) argv.push('--thumb', String(thumb));
    if (numbered === false) argv.push('--numbered=false');
    if (overlay !== undefined) argv.push('--overlay', overlay);
    const { result } = await runActionCommand(env, sheet, argv);
    const written =
      (result as { sheets?: { theme: RenderTheme; png: string; map: string }[] } | undefined)
        ?.sheets ?? [];
    const sheets = [];
    for (const row of written) {
      const map = readJson(row.map) as SheetMap;
      sheets.push({
        theme: row.theme,
        image: row.png,
        cells: map.cells.map((cell) => ({ slideId: cell.slideId, n: cell.n, box: cell.box })),
      });
    }
    return { sheets };
  });
}

export function latestRenderArtifact(
  env: RenderActionEnv,
  slideId: string,
  theme: RenderTheme,
): { image: string; record: RenderRecord } | undefined {
  const records = renderRecords(env).filter(
    (record) => record.slideId === slideId && record.theme === theme,
  );
  const record = records[records.length - 1];
  if (record === undefined) return undefined;
  const image = isAbsolute(record.image) ? record.image : resolve(renderDir(env), record.image);
  return existsSync(image) ? { image, record } : undefined;
}

export function latestSheetArtifact(
  env: RenderActionEnv,
  theme: RenderTheme,
): { image: string; map: string } | undefined {
  const paths = sheetPaths(join(env.derived, 'sheet'), theme);
  return existsSync(paths.png) && existsSync(paths.map)
    ? { image: paths.png, map: paths.map }
    : undefined;
}
