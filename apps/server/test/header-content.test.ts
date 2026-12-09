import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HeaderContentInput, renderHeaderContent } from '../src/header-content.ts';

describe('server header content', () => {
  test('leaves pages unchanged when no content is configured', async () => {
    expect(await renderHeaderContent({})).toBe('');
    expect(
      await renderHeaderContent({
        headerStyle: [],
        headerStyleFile: [],
        headerScript: [],
        headerScriptFile: [],
      }),
    ).toBe('');
  });

  test('keeps raw CSS and JavaScript separate without HTML-escaping their syntax', async () => {
    expect(
      await renderHeaderContent({
        headerStyle: ['body > p { content: "A & B"; }', '/* second style */'],
        headerScript: ['if (1 < 2) window.text = "A & B"; // comment', 'window.ready = true;'],
      }),
    ).toBe(
      '<style>body > p { content: "A & B"; }</style>\n' +
        '<style>/* second style */</style>\n' +
        '<script>if (1 < 2) window.text = "A & B"; // comment</script>\n' +
        '<script>window.ready = true;</script>',
    );
  });

  test('keeps closing-tag literals inside their style or script element', async () => {
    expect(
      await renderHeaderContent({
        headerStyle: ['body::before { content: "</StYlE>"; }'],
        headerScript: ['window.text = "</ScRiPt><div>text</div>";'],
      }),
    ).toBe(
      '<style>body::before { content: "<\\/StYlE>"; }</style>\n' +
        '<script>window.text = "<\\/ScRiPt><div>text</div>";</script>',
    );
  });

  test('reads UTF-8 files in order after the corresponding inline content', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dbx-slides-header-'));
    try {
      const styleFiles = [join(root, 'first style.css'), join(root, 'second.css')];
      const scriptFiles = [join(root, 'first script.js'), join(root, 'second.js')];
      await Promise.all([
        writeFile(styleFiles[0]!, '/* première */'),
        writeFile(styleFiles[1]!, '/* second */'),
        writeFile(scriptFiles[0]!, 'window.order.push("première");'),
        writeFile(scriptFiles[1]!, 'window.order.push("second");'),
      ]);
      expect(
        await renderHeaderContent({
          headerStyle: ['/* inline */'],
          headerStyleFile: styleFiles,
          headerScript: ['window.order = ["inline"];'],
          headerScriptFile: scriptFiles,
        }),
      ).toBe(
        '<style>/* inline */</style>\n<style>/* première */</style>\n<style>/* second */</style>\n' +
          '<script>window.order = ["inline"];</script>\n' +
          '<script>window.order.push("première");</script>\n' +
          '<script>window.order.push("second");</script>',
      );
      await mkdir(join(root, 'directory'));
      await expect(
        renderHeaderContent({ headerStyleFile: [join(root, 'directory')] }),
      ).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('rejects empty file paths', () => {
    expect(HeaderContentInput.safeParse({ headerStyleFile: [''] }).success).toBe(false);
    expect(HeaderContentInput.safeParse({ headerScriptFile: [''] }).success).toBe(false);
  });
});
