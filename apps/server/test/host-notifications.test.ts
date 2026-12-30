import { expect, test } from 'bun:test';
import { SlidesNotificationEventSchema } from '@dbx-tools/slides/embed';
import type { SlidesNotificationEvent } from '@dbx-tools/slides/embed';
import { createHostNotifications } from '../src/host-notifications.ts';

function setup(isRepeatedFailure = () => false) {
  const sent: SlidesNotificationEvent[] = [];
  const host = createHostNotifications({
    instanceId: 'frame',
    send: (message) => sent.push(SlidesNotificationEventSchema.parse(message)),
    isRepeatedFailure,
  });
  const respond = (id: string, response: string) =>
    host.receive({ type: 'dbx-slides:notification-response', id, response });
  return { sent, host, respond };
}

test('one task updates one notification from working to its result', () => {
  const { sent, host } = setup();
  host.snackbar.show({ id: 1, text: 'Preparing', status: 'working', task: 'a' });
  host.snackbar.show({ id: 2, text: 'Saved', status: 'success', task: 'a' });
  expect(sent).toMatchObject([
    { id: 'frame:a', status: 'working', persistent: true },
    { id: 'frame:a', status: 'success', persistent: false },
  ]);
  host.snackbar.settle('a');
  host.snackbar.settle('a');
  expect(sent).toHaveLength(3);
  expect(sent[2]).toEqual({ type: 'dbx-slides:notification-dismiss', id: 'frame:a' });
});

test('runs an action once and ignores unknown or malformed responses', () => {
  const { sent, host, respond } = setup();
  let undone = 0;
  host.snackbar.show({ id: 1, text: 'Deleted', action: { label: 'Undo', run: () => undone++ } });
  expect(sent[0]).toMatchObject({ id: 'frame:message-1', status: 'info', actionLabel: 'Undo' });
  respond('frame:other', 'action');
  respond('frame:message-1', 'erase');
  expect(undone).toBe(0);
  respond('frame:message-1', 'action');
  respond('frame:message-1', 'action');
  expect(undone).toBe(1);
});

test('a failure the notice already carries closes its task without a second error', () => {
  let repeated = false;
  const { sent, host, respond } = setup(() => repeated);
  let dismissed = 0;
  host.snackbar.show({ id: 1, text: 'Preparing', status: 'working', task: 'a' });
  repeated = true;
  host.snackbar.show({ id: 2, text: 'Not made', status: 'error', task: 'a' });
  host.notice({ text: 'Disk full', status: 'error', onDismiss: () => dismissed++ });
  expect(sent.slice(1)).toMatchObject([
    { type: 'dbx-slides:notification-dismiss', id: 'frame:a' },
    { id: 'frame:notice', status: 'error', text: 'Disk full', persistent: true },
  ]);
  respond('frame:notice', 'dismiss');
  expect(dismissed).toBe(1);
  host.notice(null);
  expect(sent).toHaveLength(3);
});

test('open work outlives many passing messages', () => {
  const { sent, host } = setup();
  host.notice({ text: 'Offline', status: 'error' });
  for (let id = 0; id < 80; id += 1) host.snackbar.show({ id, text: 'Copied' });
  host.notice(null);
  expect(sent.at(-1)).toEqual({ type: 'dbx-slides:notification-dismiss', id: 'frame:notice' });
});
