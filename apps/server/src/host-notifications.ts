import type { SnackbarHost, SnackbarStatus } from '@turboslide/chrome/Snackbar';
import { SlidesNotificationResponseSchema } from '@dbx-tools/slides/embed';
import type { SlidesNotificationEvent } from '@dbx-tools/slides/embed';

export type HostNotice = {
  text: string;
  status: SnackbarStatus;
  action?: { label: string; run: () => void };
  onDismiss?: () => void;
};

// A host need not answer, so the callbacks of old passing notifications are dropped.
const RETAINED = 50;

/** Hands the editor's messages to the embedding page and runs what the person picks there. */
export function createHostNotifications(options: {
  instanceId: string;
  send: (message: SlidesNotificationEvent) => void;
  /** True while a failed action rejects: its own notice already carries the error. */
  isRepeatedFailure: (text: string, status: SnackbarStatus) => boolean;
}) {
  const open = new Map<string, HostNotice & { persistent: boolean }>();
  const hostId = (id: string) => `${options.instanceId}:${id}`;

  const show = (key: string, notice: HostNotice, persistent: boolean) => {
    const id = hostId(key);
    open.delete(id);
    open.set(id, { ...notice, persistent });
    if (open.size > RETAINED) {
      const oldest = [...open].find(([, entry]) => !entry.persistent);
      if (oldest) open.delete(oldest[0]);
    }
    options.send({
      type: 'dbx-slides:notification',
      id,
      status: notice.status,
      text: notice.text,
      ...(notice.action === undefined ? {} : { actionLabel: notice.action.label }),
      persistent,
    });
  };
  const dismiss = (key: string) => {
    if (!open.delete(hostId(key))) return;
    options.send({ type: 'dbx-slides:notification-dismiss', id: hostId(key) });
  };

  const snackbar: SnackbarHost = {
    show: (message) => {
      const status = message.status ?? 'info';
      const key = message.task ?? `message-${message.id}`;
      if (options.isRepeatedFailure(message.text, status)) dismiss(key);
      else show(key, { ...message, status }, status === 'working');
    },
    settle: dismiss,
  };

  return {
    snackbar,
    /** The one lasting notice: opening, or a failure that stands until it is resolved. */
    notice: (notice: HostNotice | null) => {
      if (notice === null) dismiss('notice');
      else show('notice', notice, true);
    },
    receive: (value: unknown) => {
      const parsed = SlidesNotificationResponseSchema.safeParse(value);
      if (!parsed.success) return;
      const notice = open.get(parsed.data.id);
      if (!notice) return;
      if (parsed.data.response === 'action') {
        if (!notice.action) return;
        open.delete(parsed.data.id);
        notice.action.run();
      } else {
        open.delete(parsed.data.id);
      }
      notice.onDismiss?.();
    },
  };
}
