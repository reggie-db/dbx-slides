import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

/* the base glyphs alone (hardening HR-PC#2): the editor registers the whole set as it loads */
import { Icon } from './icons-base';
import { useLayer } from './Layer';
import {
  currentNotice,
  dismissNotice,
  drawingRegion,
  notify,
  pauseNotice,
  registerRegion,
  subscribeNotice,
} from './notice';
import type { Notice, NoticeAction, NoticeTone } from './notice';
import { tipProps } from './Tooltip';

import './Snackbar.css';

/**
 * The notice region (docs/REBUILD.md 2.4 G7; SPEC 1.1, 11.3): one `role="status"` plate at the
 * bottom left, 8 px above the bottom bar, that draws the document's one notice (notice.ts): one
 * line, at most one action (Undo), and an X. A notice leaves after 4 s, an error stays until it is
 * dismissed, and the hold waits while the pointer rests on the plate or the focus is in it. The
 * action runs and dismisses; the X dismisses; Esc dismisses while the action or the X has focus.
 * It replaced the 1.4 s toast plate of the viewer, so the viewer's sentences, the editor's
 * refusals and Undo and every page's messages share one place. Each surface that can stand alone
 * mounts a region; the oldest mounted draws and the rest stay empty. New in Turboslide (no
 * Prototemplate source).
 *
 * A host that owns the page's transport state passes `notice`: it holds the plate over the
 * store's notices until the host takes it back, so a loading line or a failed connection never
 * times out, and it has an X only when the host can be told of the dismissal.
 */
export type SnackbarState = {
  /** the notice on screen */
  message: Notice | null;
  /** shows one line for the hold, replacing the notice on screen */
  show: (text: string, action?: NoticeAction) => void;
  /** shows an error, which stays until it is dismissed or replaced */
  fail: (text: string, action?: NoticeAction) => void;
  dismiss: () => void;
};

const readNone = (): null => null;

/** The notice on screen and the three ways to change it, for a component that shows notices. */
export function useSnackbar(): SnackbarState {
  const message = useSyncExternalStore(subscribeNotice, currentNotice, readNone);
  return useMemo(
    () => ({
      message,
      show: (text: string, action?: NoticeAction) => void notify(text, { action }),
      fail: (text: string, action?: NoticeAction) => void notify(text, { action, tone: 'error' }),
      dismiss: () => dismissNotice(),
    }),
    [message],
  );
}

/** A notice the caller holds on the plate; it stays until the caller passes `undefined`. */
export type PinnedNotice = {
  text: string;
  tone?: NoticeTone;
  /**
   * draws a `.ts-snackbar-spinner` slot before the text. The chrome holds no looping motion
   * (docs/REBUILD.md), so the host's own sheet draws and turns it.
   */
  busy?: boolean;
  action?: NoticeAction;
  /** draws the X and takes Esc; without it the notice cannot be dismissed */
  onDismiss?: () => void;
};

export type SnackbarProps = { notice?: PinnedNotice | undefined };

export function Snackbar({ notice: pinned }: SnackbarProps = {}) {
  const [region, setRegion] = useState<number | null>(null);
  useLayoutEffect(() => {
    const registered = registerRegion();
    setRegion(registered.id);
    return registered.release;
  }, []);
  const drawing = useSyncExternalStore(subscribeNotice, drawingRegion, readNone);
  const notice = useSyncExternalStore(subscribeNotice, currentNotice, readNone);
  const mine = region !== null && drawing === region;
  const message = mine ? (pinned ?? notice) : null;
  const alert = pinned?.tone === 'error';
  /* the toast layer of the stacking scale while a notice shows: in the browser's top layer, over
     an open dialog and the slideshow, so Share's Copy Link confirmation reads and takes the
     pointer over the Share dialog (docs/DESIGN.md 2.2, 2.3; chrome.layers.toast-over-dialog) */
  const plate = useRef<HTMLDivElement>(null);
  useLayer(plate, { layer: 'toast', open: message !== null });
  if (region !== null && !mine) return null;
  const dismissible = pinned === undefined || pinned.onDismiss !== undefined;
  const close = () => {
    if (pinned === undefined) dismissNotice(notice?.id);
    else pinned.onDismiss?.();
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || !dismissible) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  return (
    <div
      ref={plate}
      className={message === null ? 'ts-snackbar pt-float' : 'ts-snackbar pt-float is-on'}
      role={alert ? 'alert' : 'status'}
      aria-live={alert ? 'assertive' : 'polite'}
      aria-atomic="true"
      data-control="snackbar"
      data-tone={message?.tone}
      onKeyDown={onKeyDown}
      onPointerEnter={() => pauseNotice(true)}
      onPointerLeave={() => pauseNotice(false)}
      onFocus={() => pauseNotice(true)}
      onBlur={(event) => {
        if (!(
          event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
        ))
          pauseNotice(false);
      }}
    >
      {message === null ? null : (
        <>
          {pinned?.busy === true ? (
            <span className="ts-snackbar-spinner" aria-hidden="true" />
          ) : null}
          {message.tone === 'error' ? (
            <span className="ts-snackbar-icon" aria-hidden="true">
              <Icon name="exclamation" />
            </span>
          ) : null}
          {/* a long error scrolls inside the plate, so the keyboard reaches it */}
          <span className="ts-snackbar-text" tabIndex={message.tone === 'error' ? 0 : undefined}>
            {message.text}
          </span>
          {message.action !== undefined ? (
            <button
              type="button"
              className="ts-snackbar-action"
              data-control="snackbar.action"
              onClick={() => {
                message.action?.run();
                close();
              }}
              {...tipProps({
                name: message.action.label,
                doc: dismissible ? 'Esc dismisses the message' : 'Try the action again',
              })}
            >
              {message.action.label}
            </button>
          ) : null}
          {dismissible ? (
            <button
              type="button"
              className="ts-snackbar-x"
              aria-label="Dismiss"
              data-control="snackbar.dismiss"
              onClick={close}
              {...tipProps({ name: 'Dismiss', doc: 'Closes the message', key: 'Esc' })}
            >
              <Icon name="close" />
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}
