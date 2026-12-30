import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useCallback, useRef, useState } from 'react';

/* the base glyphs alone (hardening HR-PC#2): the editor registers the whole set as it loads */
import { Icon } from './icons-base';
import { useLayer } from './Layer';
import { useMountEffect } from './lib/useMountEffect';
import { tipProps } from './Tooltip';

import './Snackbar.css';

/**
 * The snackbar (SPEC 1.1, 11.3; R08 B11): one sentence at the bottom left above the bottom
 * bar, held for 5 s, with at most one action (Undo) and an X. It replaces the 1.4 s toast plate,
 * which could not take a click. `useSnackbar()` owns the message and the hold and hands the shell
 * a `show(text, action)`; a new message replaces the one on screen and restarts the hold; the
 * action runs and dismisses; the X dismisses; Esc dismisses while the action or the X has focus.
 * The plate stays mounted so the live region announces each message. Loading and error states
 * can be controlled by the caller without the transient message timer.
 * New in Turboslide (no Prototemplate source).
 */
export const SNACKBAR_HOLD_MS = 5000;

export type SnackbarAction = { label: string; run: () => void };

export type SnackbarStatus = 'info' | 'working' | 'success' | 'error';

export type SnackbarOptions = {
  /** what the message reports; `working` draws the spinner */
  status?: SnackbarStatus;
  /** one piece of work: its `working` message stays until a later message of the task settles it */
  task?: string;
};

export type SnackbarMessage = {
  id: number;
  text: string;
  action?: SnackbarAction;
} & SnackbarOptions;

/** An embedding page that draws the messages in place of the plate. */
export type SnackbarHost = {
  show: (message: SnackbarMessage) => void;
  /** the task ended with nothing to say */
  settle: (task: string) => void;
};

let tasks = 0;
/** A new id for `SnackbarOptions.task`. */
export function snackbarTask(): string {
  tasks += 1;
  return `task-${tasks}`;
}

export type SnackbarState = {
  message: SnackbarMessage | null;
  /** shows the sentence for the hold, replacing the message on screen */
  show: (text: string, action?: SnackbarAction, options?: SnackbarOptions) => void;
  /** ends a task that has no closing message */
  settle: (task: string) => void;
  dismiss: () => void;
};

export function useSnackbar(hold: number = SNACKBAR_HOLD_MS, host?: SnackbarHost): SnackbarState {
  const [message, setMessage] = useState<SnackbarMessage | null>(null);
  const timer = useRef(0);
  const count = useRef(0);
  /* the work in progress, shown again when a message that covered it ends */
  const working = useRef<SnackbarMessage | null>(null);
  const hostRef = useRef(host);
  hostRef.current = host;

  useMountEffect(() => () => window.clearTimeout(timer.current));

  const dismiss = useCallback(() => {
    window.clearTimeout(timer.current);
    working.current = null;
    setMessage(null);
  }, []);

  const settle = useCallback((task: string) => {
    hostRef.current?.settle(task);
    if (working.current?.task === task) working.current = null;
    setMessage((shown) => (shown?.task === task ? working.current : shown));
  }, []);

  const show = useCallback(
    (text: string, action?: SnackbarAction, options: SnackbarOptions = {}) => {
      count.current += 1;
      const next: SnackbarMessage = {
        id: count.current,
        text,
        ...(action === undefined ? {} : { action }),
        ...options,
      };
      if (hostRef.current) {
        dismiss();
        hostRef.current.show(next);
        return;
      }
      window.clearTimeout(timer.current);
      setMessage(next);
      if (next.status === 'working' && next.task !== undefined) {
        working.current = next;
        return;
      }
      if (next.task !== undefined && working.current?.task === next.task) working.current = null;
      timer.current = window.setTimeout(() => setMessage(working.current), hold);
    },
    [hold, dismiss],
  );

  return { message, show, settle, dismiss };
}

export type SnackbarProps = {
  message: SnackbarMessage | null;
  onDismiss?: () => void;
  busy?: boolean;
  tone?: 'neutral' | 'error';
};

export function Snackbar({
  message,
  onDismiss,
  busy = message?.status === 'working',
  tone = message?.status === 'error' ? 'error' : 'neutral',
}: SnackbarProps) {
  /* the toast layer of the stacking scale while a message shows: in the browser's top layer, over
     an open dialog, so Share's Copy Link confirmation reads and takes the pointer over the Share
     dialog (docs/DESIGN.md 2.2, 2.3; chrome.layers.toast-over-dialog) */
  const plate = useRef<HTMLDivElement>(null);
  useLayer(plate, { layer: 'toast', open: message !== null });
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || onDismiss === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    onDismiss();
  };
  return (
    <div
      ref={plate}
      className={message === null ? 'ts-snackbar pt-float' : 'ts-snackbar pt-float is-on'}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
      data-tone={tone}
      data-control="snackbar"
      onKeyDown={onKeyDown}
    >
      {message === null ? null : (
        <>
          {busy ? (
            <span className="ts-snackbar-spinner" aria-hidden="true" />
          ) : tone === 'error' ? (
            <span className="ts-snackbar-icon" aria-hidden="true">
              <Icon name="exclamation" />
            </span>
          ) : null}
          <span className="ts-snackbar-text" tabIndex={tone === 'error' ? 0 : undefined}>
            {message.text}
          </span>
          {message.action !== undefined ? (
            <button
              type="button"
              className="ts-snackbar-action"
              data-control="snackbar.action"
              onClick={() => {
                message.action?.run();
                onDismiss?.();
              }}
              {...tipProps({
                name: message.action.label,
                doc: onDismiss ? 'Esc dismisses the message' : 'Try the action again',
              })}
            >
              {message.action.label}
            </button>
          ) : null}
          {onDismiss === undefined ? null : (
            <button
              type="button"
              className="ts-snackbar-x"
              aria-label="Dismiss"
              data-control="snackbar.dismiss"
              onClick={onDismiss}
              {...tipProps({ name: 'Dismiss', key: 'Esc' })}
            >
              <Icon name="close" />
            </button>
          )}
        </>
      )}
    </div>
  );
}
