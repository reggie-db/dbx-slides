import { readFile } from 'node:fs/promises';

import { el } from '@turboslide/render/html';

import { HeaderContentInput } from '@dbx-tools/slides/options';
import type { HeaderContentOptions } from '@dbx-tools/slides/options';

export { HeaderContentInput };
export type { HeaderContentOptions };

/** Trusted startup configuration, not deck content. Each source gets its own raw-text element. */
export async function renderHeaderContent(options: HeaderContentOptions): Promise<string> {
  const input = HeaderContentInput.parse(options);
  const [styleFiles, scriptFiles] = await Promise.all([
    Promise.all((input.headerStyleFile ?? []).map((path) => readFile(path, 'utf8'))),
    Promise.all((input.headerScriptFile ?? []).map((path) => readFile(path, 'utf8'))),
  ]);
  return [
    ...[...(input.headerStyle ?? []), ...styleFiles].map((content) =>
      el('style', {}, content.replace(/<\/(style)/gi, '<\\/$1')),
    ),
    ...[...(input.headerScript ?? []), ...scriptFiles].map((content) =>
      el('script', {}, content.replace(/<\/(script)/gi, '<\\/$1')),
    ),
  ].join('\n');
}
