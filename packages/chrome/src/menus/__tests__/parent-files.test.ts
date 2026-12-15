import { describe, expect, it } from 'vitest';
import { DEFAULT_MENU_CONTEXT, isPresent, itemById } from '../model.ts';
import { unavailableItemIds } from '../requirements.ts';

describe('parent-managed file controls', () => {
  const context = {
    ...DEFAULT_MENU_CONTEXT,
    disableFileActions: true,
    settings: { ...DEFAULT_MENU_CONTEXT.settings, advancedTools: true },
  };
  it('hides file navigation, naming and uploads even with advanced tools enabled', () => {
    for (const id of [
      'file.new.presentation',
      'file.open',
      'file.makeCopy.entire',
      'file.rename',
      'file.moveToTrash',
      'file.saveAsTemplate',
      'title.name',
      'title.saveState',
      'insert.image.upload',
      'insert.image.byUrl',
      'format.image.replaceImage.upload',
    ])
      expect(isPresent(itemById(id), context), id).toBe(false);
  });
  it('keeps exports, internal slide import and ordinary editing available', () => {
    for (const id of ['file.download', 'file.importSlides', 'insert.textBox', 'edit.undo']) {
      expect(isPresent(itemById(id), context), id).toBe(
        isPresent(itemById(id), {
          ...context,
          disableFileActions: false,
        }),
      );
    }
    expect(isPresent(itemById('file.open'), { ...context, disableFileActions: false })).toBe(true);
  });
});

describe('host-unavailable actions', () => {
  it('lists the rows that run a missing action, and the dialog rows that need it', () => {
    const ids = unavailableItemIds(['build.run', 'slide.import']);
    expect(ids).toEqual(expect.arrayContaining(['file.download.html', 'file.importSlides']));
    expect(ids).not.toContain('file.download.pptx');
    expect(ids).not.toContain('file.download.zip');
  });

  it('hides a row whose action the host lacks, and keeps the rest of the menu', () => {
    const hidden = unavailableItemIds(['build.run']);
    const context = { ...DEFAULT_MENU_CONTEXT, hiddenItems: hidden };
    expect(isPresent(itemById('file.download.html'), context)).toBe(false);
    expect(isPresent(itemById('file.download.zip'), context)).toBe(true);
  });
});
