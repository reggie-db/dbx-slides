import { expect, test } from 'bun:test';

import { standaloneChromeHtml } from '@turboslide/viewer/standalone/chrome';

test('an embedded viewer leaves theme and shortcuts to its host and offers a download', () => {
  const markup = (embedded: boolean) =>
    standaloneChromeHtml('Deck', { embedded }).split('</style>')[1]!;
  for (const action of ['theme', 'help']) {
    expect(markup(false)).toContain(`data-act="${action}"`);
    expect(markup(true)).not.toContain(`data-act="${action}"`);
  }
  expect(markup(true)).toContain('data-act="download"');
  expect(markup(false)).not.toContain('data-act="download"');
});
