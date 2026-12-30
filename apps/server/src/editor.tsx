import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';

import { Overlay } from '@turboslide/chrome/Overlay';
import { Snackbar } from '@turboslide/chrome/Snackbar';
import { ViewerShell } from '@turboslide/chrome/ViewerShell';
import { usePtShell, usePtStage } from '@turboslide/chrome/shell-context';
import type { EditorShellInput } from '@turboslide/chrome/editor-shell';
import { downloadFromPage, fileNameOf } from '@turboslide/chrome/download';
import '@turboslide/chrome/tokens.css';
import { Editor } from '@turboslide/viewer/Editor';
import type { EditorHandle, EditorProps } from '@turboslide/viewer/Editor';
import { flushHeldBursts, heldBursts, subscribeHeldBursts } from '@turboslide/viewer/InlineText';
import { measureForCanvas } from '@turboslide/viewer/canvas-measure';
import { cellPointer } from '@turboslide/viewer/Selection';
import type { Selection } from '@turboslide/viewer/Selection';
import { setDocumentTheme } from '@turboslide/viewer/theme';
import { APPEARANCE_STORAGE } from '@turboslide/chrome/editor-shell';
import { deckAppearance } from '@turboslide/schema/deck';
import { ACTIONS, buildRunOutputSchema, isActionId } from '@turboslide/schema/actions';
import type { ActionId } from '@turboslide/schema/actions';
import { CONVERSION_IDS, toCanvas } from '@turboslide/schema/canvas';
import type { DeckDocument, Slide } from '@turboslide/schema/deck';
import { diffDecks } from '@turboslide/schema/diff';
import { isCanvasSlide, slideBlocks, slideOrder, slideTitle } from '@turboslide/schema/deck';
import type { Mutation } from '@turboslide/schema/mutations';
import { exportReportSchema } from '@turboslide/schema/export';
import { slideFieldOf, slideFieldPath } from '@turboslide/schema/mutations';
import type { BlockSetInput, SlideUpdateInput } from '@turboslide/cli/store-actions';
import { createEditHistory } from '@turboslide/agent/window/history';

import {
  assetBase,
  bundleDownloadPath,
  bundleUploadResponseSchema,
  documentSchema,
  exportDownloadPath,
  pagePath,
  responseJson,
  serverPath,
  VIEWER_PATHS,
  VIEWER_USER_HEADER,
} from './shared.ts';
import '@turboslide/viewer/Stage.css';
import './editor.css';
import { createHostBridge } from './host-bridge.ts';
import { createHostNotifications } from './host-notifications.ts';
import type { HostNotice } from './host-notifications.ts';
import { applyHostTokens } from './host-theme.ts';
import {
  SlidesNotificationModeMessageSchema,
  SlidesThemeTokensSchema,
} from '@dbx-tools/slides/embed';

const root = document.getElementById('root');
if (root === null) throw new Error('The editor root is missing');
const params = new URL(location.href).searchParams;
const basePath = new URL(document.baseURI).pathname;
const routePath = (route: string): string => serverPath(route, basePath);
const deckId = params.get('deck')!;
const user = root.dataset.user;
const disableFileActions = root.dataset.disableFileActions === 'true';
// render.slide returns filesystem paths here; the editor has no browser download adapter for it.
const unavailableActions: ActionId[] = [
  ...(root.dataset.unavailableActions ?? '').split(' ').filter(isActionId),
  'render.slide',
];
if (user === undefined) throw new Error('The editor identity is missing');
const initialSlide = Math.max(1, Number.parseInt(params.get('slide') ?? '1', 10) || 1);
const query = new URLSearchParams({ deck: deckId });
const identityHeaders = { [VIEWER_USER_HEADER]: user };

async function measuredCanvasSlide(document: DeckDocument, slide: Slide): Promise<Slide | null> {
  if (isCanvasSlide(slide)) return slide;
  const boxes = await measureForCanvas(document, slide, deckAppearance(document.deck), {
    assetBase: assetBase(deckId, user, basePath),
  });
  return toCanvas(slide, boxes)?.slide ?? null;
}

// Chrome plans address pseudo blocks at /text. Bind their documented measured conversion
// before dispatch, just as a native canvas gesture does (SPEC-2 1.6, editor-shell.ts).
async function prepareAction(
  id: ActionId,
  input: object,
  document: DeckDocument,
): Promise<{ id: ActionId; input: object }> {
  if (id !== 'slide.update' && id !== 'block.set') return { id, input };
  // ActionSpec erases its Zod output type. These are the registered handlers' input types.
  const parsed = ACTIONS[id].input.parse(input) as SlideUpdateInput | BlockSetInput;
  const slide = document.slides[parsed.slideId];
  if (!slide || isCanvasSlide(slide)) return { id, input };
  const mutations: Mutation[] =
    'mutations' in parsed
      ? parsed.mutations
      : [
          {
            op: 'block.set',
            slideId: parsed.slideId,
            blockId: parsed.blockId,
            path: parsed.path,
            value: parsed.value,
          },
        ];
  if (mutations.some((mutation) => mutation.op === 'slide.replace')) return { id, input };
  const blockIds = new Set(slideBlocks(slide).map(({ block }) => block.id));
  const needsCanvas = mutations.some((mutation) => {
    if (!('blockId' in mutation) || blockIds.has(mutation.blockId)) return false;
    if (!CONVERSION_IDS[slide.kind].includes(mutation.blockId)) return false;
    const field = slideFieldOf(slide, mutation.blockId);
    return !(
      mutation.op.startsWith('text.') &&
      'path' in mutation &&
      field !== null &&
      mutation.path === slideFieldPath(field)
    );
  });
  if (!needsCanvas) return { id, input };
  const converted = await measuredCanvasSlide(document, slide);
  if (!converted) throw new Error('Cannot convert the selected slide for formatting');
  return {
    id: 'slide.update',
    input: {
      slideId: slide.id,
      mutations: [{ op: 'slide.replace', slideId: slide.id, slide: converted }, ...mutations],
    },
  };
}

function canvasRefusal(error: unknown): boolean {
  return (
    error instanceof Error && error.message.includes('this transport has no measurer to convert it')
  );
}

function actionSlideId(input: object, error: unknown): string | null {
  const direct = (input as { slideId?: unknown }).slideId;
  if (typeof direct === 'string') return direct;
  if (!(error instanceof Error)) return null;
  return /Slide "([^"]+)"/.exec(error.message)?.[1] ?? null;
}

function Stage(props: Omit<EditorProps, 'stageSize' | 'narrow' | 'theme'>) {
  const { stageSize } = usePtStage();
  const { narrow } = usePtShell();
  // The slides keep the deck's own colors, whatever theme the editor around them has.
  return (
    <Editor
      {...props}
      stageSize={stageSize}
      narrow={narrow}
      theme={deckAppearance(props.document.deck)}
    />
  );
}

// The embedding application's theme drives the editor chrome.
window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window.parent || event.origin !== window.location.origin) return;
  const data = event.data as { type?: unknown; theme?: unknown; tokens?: unknown } | null;
  if (data?.type !== 'dbx-slides:theme') return;
  if (data.theme !== 'dark' && data.theme !== 'light') return;
  localStorage.removeItem(APPEARANCE_STORAGE);
  // Only the editor around the slides: applyTheme would also swap the slides' own pictures.
  setDocumentTheme(data.theme);
  applyHostTokens(SlidesThemeTokensSchema.safeParse(data.tokens).data);
});

// A host may choose before React mounts, so the page listens from the start.
let hostNotifications = false;
let onNotificationMode = () => {};
window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (window.parent === window) return;
  if (event.source !== window.parent || event.origin !== location.origin) return;
  const message = SlidesNotificationModeMessageSchema.safeParse(event.data);
  if (!message.success) return;
  hostNotifications = message.data.mode === 'host';
  onNotificationMode();
});
function subscribeNotificationMode(listener: () => void): () => void {
  onNotificationMode = listener;
  return () => {
    onNotificationMode = () => {};
  };
}

type HistoryAction = { id: ActionId; input: Record<string, unknown> };

function withCurrentRevision(
  id: ActionId,
  input: Record<string, unknown>,
  revision: number,
): Record<string, unknown> {
  const candidate = { ...input, baseRevision: revision };
  return ACTIONS[id].input.safeParse(candidate).success ? candidate : input;
}

function mutationSlideId(mutation: Mutation): string | undefined {
  if (mutation.op === 'slide.insert') return mutation.slide.id;
  return 'slideId' in mutation ? mutation.slideId : undefined;
}

/**
 * Undo remains a forward write through the native action dispatcher. Slide mutations can share
 * one slide.update; the two deck-level mutations the direct editor currently creates use their
 * owning actions.
 */
function historyActions(mutations: readonly Mutation[]): HistoryAction[] {
  const actions: HistoryAction[] = [];
  let slideId: string | undefined;
  let slideMutations: Mutation[] = [];
  const flushSlide = () => {
    if (slideId !== undefined && slideMutations.length > 0) {
      actions.push({ id: 'slide.update', input: { slideId, mutations: slideMutations } });
    }
    slideId = undefined;
    slideMutations = [];
  };
  for (const mutation of mutations) {
    const target = mutationSlideId(mutation);
    if (target !== undefined) {
      if (slideId !== undefined && slideId !== target) flushSlide();
      slideId = target;
      slideMutations.push(mutation);
      continue;
    }
    flushSlide();
    if (mutation.op === 'deck.set') {
      actions.push({
        id: 'deck.set',
        input: {
          path: mutation.path,
          ...(mutation.value === undefined ? {} : { value: mutation.value }),
        },
      });
      continue;
    }
    if (mutation.op === 'section.set') {
      actions.push({ id: 'section.set', input: { sections: mutation.sections } });
      continue;
    }
    throw new TypeError(`Undo does not yet support ${mutation.op}`);
  }
  flushSlide();
  return actions;
}

function App() {
  const [document, setDocument] = useState<DeckDocument | null>(null);
  const current = useRef(document);
  const [slideId, setSlideId] = useState('');
  const [selection, setSelection] = useState<Selection>(null);
  const [editorHandle, setEditorHandle] = useState<EditorHandle | null>(null);
  const [selectionTick, updateSelection] = useState(0);
  const [failure, setFailure] = useState('');
  const failed = useRef('');
  // Set while a failed action rejects, so its caller does not report the same failure again.
  const rejecting = useRef(false);
  const notifyHost = useSyncExternalStore(subscribeNotificationMode, () => hostNotifications);
  const pending = useRef(0);
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  const history = useRef(createEditHistory());
  const [historyTick, updateHistory] = useState(0);
  const editorHandleRef = useRef(editorHandle);
  editorHandleRef.current = editorHandle;
  const bridge = useRef<ReturnType<typeof createHostBridge> | null>(null);

  const reportFailure = useCallback((error: unknown) => {
    failed.current = error instanceof Error ? error.message : String(error);
    setFailure(failed.current);
    bridge.current?.publish();
  }, []);

  const [notifications] = useState(() =>
    createHostNotifications({
      instanceId: crypto.randomUUID(),
      send: (message) => window.parent.postMessage(message, location.origin),
      isRepeatedFailure: (text, status) =>
        rejecting.current && (status === 'error' || text === failed.current),
    }),
  );

  useEffect(() => {
    if (window.parent === window) return;
    const receive = (event: MessageEvent<unknown>) => {
      if (event.source !== window.parent || event.origin !== location.origin) return;
      notifications.receive(event.data);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [notifications]);

  const refresh = useCallback(async () => {
    const response = await fetch(`${routePath(VIEWER_PATHS.document)}?${query}`, {
      headers: identityHeaders,
    });
    const loaded = documentSchema.parse(await responseJson(response));
    current.current = loaded;
    setDocument(loaded);
    bridge.current?.publish();
    return loaded;
  }, []);

  useEffect(() => {
    void refresh().catch(reportFailure);
  }, [refresh, reportFailure]);

  const executeAction = useCallback(
    async (id: ActionId, input: unknown, recordHistory: boolean) => {
      if (
        disableFileActions &&
        [
          'asset.add',
          'deck.create',
          'deck.copy',
          'deck.rename',
          'deck.trash',
          'deck.restore',
          'deck.remove',
        ].includes(id)
      )
        throw new Error('File actions are managed by the parent');
      if (!input || typeof input !== 'object' || Array.isArray(input))
        throw new TypeError('An action input must be an object');
      const before = current.current;
      if (!before) throw new Error('The presentation is still loading');
      if (id === 'deck.pack') {
        try {
          const name = fileNameOf(before.deck.title, before.deck.id, 'zip');
          const saved = await downloadFromPage(bundleDownloadPath(before.deck.id, user, basePath), {
            name,
          });
          failed.current = '';
          setFailure('');
          return { name: saved?.name ?? name };
        } catch (error) {
          reportFailure(error);
          throw error;
        }
      }
      const post = async (actionId: ActionId, body: Record<string, unknown>) =>
        responseJson(
          await fetch(`${routePath(VIEWER_PATHS.actions)}${actionId}?${query}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...identityHeaders },
            body: JSON.stringify(body),
          }),
        );
      try {
        const prepared = await prepareAction(
          id,
          withCurrentRevision(id, input as Record<string, unknown>, before.deck.revision),
          before,
        );
        const body = withCurrentRevision(
          prepared.id,
          prepared.input as Record<string, unknown>,
          current.current?.deck.revision ?? before.deck.revision,
        );
        let result: unknown;
        try {
          result = await post(prepared.id, body);
        } catch (error) {
          if (!canvasRefusal(error)) throw error;
          const targetId = actionSlideId(prepared.input, error);
          const latest = current.current;
          const target = targetId === null ? undefined : latest?.slides[targetId];
          if (!latest || !target) throw error;
          const converted = await measuredCanvasSlide(latest, target);
          if (!converted || converted === target) throw error;
          await post('slide.update', {
            slideId: target.id,
            mutations: [{ op: 'slide.replace', slideId: target.id, slide: converted }],
            baseRevision: latest.deck.revision,
          });
          const convertedDocument = await refresh();
          result = await post(
            prepared.id,
            withCurrentRevision(
              prepared.id,
              prepared.input as Record<string, unknown>,
              convertedDocument.deck.revision,
            ),
          );
        }
        if (prepared.id === 'build.run') {
          const built = buildRunOutputSchema.parse(result);
          const failures = built.assertions.filter((assertion) => !assertion.passed);
          if (failures.length > 0) {
            throw new Error(failures.map((assertion) => assertion.detail).join('; '));
          }
          const name = fileNameOf(before.deck.title, before.deck.id, 'html');
          await downloadFromPage(exportDownloadPath(before.deck.id, built.path, user, basePath), {
            name,
          });
          result = { ...built, name };
        }
        if (prepared.id === 'export.run') {
          const report = exportReportSchema.parse(result);
          const path =
            report.files.find((file) => file.path.endsWith('.zip'))?.path ??
            report.files.find((file) => file.path.endsWith(`.${report.format}`))?.path;
          if (path === undefined) throw new Error(`The ${report.format} export made no file`);
          const name = path.endsWith('.zip')
            ? fileNameOf(before.deck.title, before.deck.id, 'zip')
            : fileNameOf(before.deck.title, before.deck.id, report.format);
          const saved = await downloadFromPage(
            exportDownloadPath(before.deck.id, path, user, basePath),
            {
              name,
            },
          );
          result = { ...report, name: saved?.name ?? name };
        }
        const after = await refresh();
        if (recordHistory) {
          const mutations = diffDecks(before, after);
          if (mutations.length > 0) {
            history.current.push({
              mutations,
              inverse: diffDecks(after, before),
              label: ACTIONS[id].label,
            });
            updateHistory((tick) => tick + 1);
          }
        }
        failed.current = '';
        setFailure('');
        bridge.current?.publish();
        return result;
      } catch (error) {
        reportFailure(error);
        const loaded = await refresh().catch(() => null);
        if (loaded && loaded.deck.revision !== before.deck.revision) {
          history.current.clear();
          updateHistory((tick) => tick + 1);
        }
        // Callers hear the rejection in microtasks, before this timer.
        rejecting.current = true;
        setTimeout(() => {
          rejecting.current = false;
        });
        throw error;
      }
    },
    [refresh, reportFailure],
  );

  const enqueue = useCallback((run: () => Promise<unknown>) => {
    pending.current += 1;
    bridge.current?.publish();
    const operation = tail.current.then(run).finally(() => {
      pending.current -= 1;
      bridge.current?.publish();
    });
    tail.current = operation.catch(() => undefined);
    return operation;
  }, []);

  useEffect(() => {
    if (!disableFileActions) return;
    const blockFile = (event: Event) => {
      if (event instanceof DragEvent && event.dataTransfer?.types.includes('Files')) {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (event instanceof ClipboardEvent && event.clipboardData?.files.length) {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (
        event.type === 'click' &&
        event.target instanceof HTMLInputElement &&
        event.target.type === 'file'
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (
        event instanceof KeyboardEvent &&
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === 'o'
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    for (const type of ['dragover', 'drop', 'paste', 'click', 'keydown']) {
      window.document.addEventListener(type, blockFile, true);
    }
    return () => {
      for (const type of ['dragover', 'drop', 'paste', 'click', 'keydown']) {
        window.document.removeEventListener(type, blockFile, true);
      }
    };
  }, []);

  useEffect(() => {
    if (window.parent === window) return;
    const host = createHostBridge({
      scope: { instanceId: crypto.randomUUID(), basePath, deckId, user: user! },
      read: () => ({
        ready: current.current !== null,
        dirty: pending.current > 0 || heldBursts() > 0 || Boolean(failed.current),
        saving: pending.current > 0,
        error: failed.current || null,
        revision: current.current?.deck.revision ?? null,
      }),
      flush: async () => {
        editorHandleRef.current?.commitText();
        flushHeldBursts();
        // Text commits can append to the queue while a preceding save settles.
        let observed: Promise<unknown>;
        do {
          observed = tail.current;
          await observed;
        } while (observed !== tail.current);
      },
      send: (message) => window.parent.postMessage(message, location.origin),
    });
    bridge.current = host;
    const receive = (event: MessageEvent<unknown>) => {
      if (event.source !== window.parent || event.origin !== location.origin) return;
      host.receive(event.data);
    };
    window.addEventListener('message', receive);
    const unsubscribe = subscribeHeldBursts(() => host.publish());
    host.publish('ready');
    return () => {
      bridge.current = null;
      unsubscribe();
      window.removeEventListener('message', receive);
      host.dispose();
    };
  }, []);

  // Serialize writes and read the revision at execution time, not from a stale React render.
  const dispatch = useCallback<EditorShellInput['dispatch']>(
    (id, input) => {
      if (!input || typeof input !== 'object' || Array.isArray(input))
        return Promise.reject(new TypeError('An action input must be an object'));
      return enqueue(() => executeAction(id, input, true));
    },
    [enqueue, executeAction],
  );

  const applyHistory = useCallback(
    async (mutations: readonly Mutation[]) => {
      for (const action of historyActions(mutations)) {
        await executeAction(action.id, action.input, false);
      }
    },
    [executeAction],
  );

  const undo = useCallback(() => {
    void enqueue(async () => {
      const entry = history.current.undo();
      if (!entry) return;
      updateHistory((tick) => tick + 1);
      try {
        await applyHistory(entry.inverse);
      } catch (error) {
        history.current.revert('undo', entry);
        updateHistory((tick) => tick + 1);
        throw error;
      }
    }).catch(() => undefined);
  }, [applyHistory, enqueue]);

  const redo = useCallback(() => {
    void enqueue(async () => {
      const entry = history.current.redo();
      if (!entry) return;
      updateHistory((tick) => tick + 1);
      try {
        await applyHistory(entry.mutations);
      } catch (error) {
        history.current.revert('redo', entry);
        updateHistory((tick) => tick + 1);
        throw error;
      }
    }).catch(() => undefined);
  }, [applyHistory, enqueue]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      flushHeldBursts();
      if (pending.current > 0 || heldBursts() > 0 || failed.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, []);

  const sections = useMemo(
    () =>
      document?.deck.sections.map((section) => ({
        id: section.id,
        label: section.name,
        items: section.slideIds
          .filter((id) => document.slides[id] !== undefined)
          .map((id, index) => ({
            id,
            title: slideTitle(document.slides[id]!, index + 1),
          })),
      })) ?? [],
    [document],
  );
  const order = document ? slideOrder(document.deck) : [];
  const activeId = order.includes(slideId) ? slideId : (order[initialSlide - 1] ?? order[0] ?? '');
  const index = order.indexOf(activeId);
  const menu = useMemo(
    () => editorHandle?.menuSelection(),
    [editorHandle, selection, selectionTick, document],
  );
  const shellSelection: EditorShellInput['selection'] = selection
    ? {
        ...menu,
        blockId: selection.blockId,
        text: selection.kind === 'run',
        ...(() => {
          const cell = selection.kind === 'run' ? cellPointer(selection.pointer) : null;
          return cell ? { cell: { row: cell.row, column: cell.col } } : {};
        })(),
      }
    : null;

  useEffect(() => {
    if (index < 0) return;
    const next = pagePath('editor', deckId, index + 1, user, { basePath });
    if (`${location.pathname}${location.search}` !== next) {
      window.history.replaceState(null, '', next);
    }
  }, [index]);

  const opened = document !== null && activeId !== '';
  const notice = useMemo<HostNotice | null>(() => {
    if (failure === '') return opened ? null : { text: 'Opening presentation…', status: 'working' };
    if (opened) return { text: failure, status: 'error', onDismiss: () => setFailure('') };
    return {
      text: failure,
      status: 'error',
      action: {
        label: 'Retry',
        run: () => {
          setFailure('');
          void refresh()
            .then(() => {
              failed.current = '';
              bridge.current?.publish();
            })
            .catch(reportFailure);
        },
      },
    };
  }, [failure, opened, refresh, reportFailure]);

  useEffect(() => {
    if (notifyHost) notifications.notice(notice);
  }, [notifyHost, notice, notifications]);

  const nativeNotice =
    notifyHost || notice === null
      ? undefined
      : { message: { id: 0, ...notice }, onDismiss: notice.onDismiss };
  if (!document || !activeId)
    return nativeNotice === undefined ? null : <Snackbar {...nativeNotice} />;

  const editor: EditorShellInput = {
    disableFileActions,
    unavailableActions,
    export: { defaultPptxMode: 'native' },
    notice: nativeNotice,
    notifications: notifyHost ? notifications.snackbar : undefined,
    deckId,
    document,
    slideId: activeId,
    selection: shellSelection,
    revision: document.deck.revision,
    dispatch,
    commit: (mutations) =>
      dispatch('slide.update', {
        slideId: activeId,
        mutations,
        baseRevision: document.deck.revision,
      }),
    history: {
      // The tick makes this object follow the stack after every edit, undo and redo.
      canUndo: history.current.canUndo(),
      canRedo: history.current.canRedo(),
      undo,
      redo,
    },
    assetUrl: (path) => `${assetBase(deckId, user, basePath)}${path}`,
    readDeck: async (sourceDeckId) => {
      const source = documentSchema.parse(
        await responseJson(
          await fetch(
            `${routePath(VIEWER_PATHS.document)}?${new URLSearchParams({ deck: sourceDeckId })}`,
            {
              headers: identityHeaders,
            },
          ),
        ),
      );
      return {
        id: source.deck.id,
        title: source.deck.title,
        slides: slideOrder(source.deck).map((id, n) => ({
          id,
          title: slideTitle(source.slides[id]!, n + 1),
          n: n + 1,
        })),
      };
    },
    uploadBundle: disableFileActions
      ? undefined
      : async (file) =>
          bundleUploadResponseSchema.parse(
            await responseJson(
              await fetch(routePath(VIEWER_PATHS.bundleUpload), {
                method: 'POST',
                headers: { 'Content-Type': file.type || 'application/zip', ...identityHeaders },
                body: file,
              }),
            ),
          ),
    navigate: (path, newTab = false) => {
      const match = /^\/edit\/([^/]+)$/.exec(path);
      const target =
        match === null
          ? path
          : pagePath('editor', decodeURIComponent(match[1] ?? ''), 1, user, { basePath });
      if (newTab) window.open(target, '_blank', 'noopener');
      else location.assign(target);
    },
    editor: editorHandle ?? undefined,
    assistMode: 'off',
    present: {
      start: (fromBeginning) =>
        window.open(
          pagePath('viewer', deckId, fromBeginning ? 1 : Math.max(1, index + 1), user, {
            basePath,
            present: true,
          }),
          '_blank',
          'noopener',
        ),
      presenterView: () =>
        window.open(
          pagePath('viewer', deckId, Math.max(1, index + 1), user, { basePath }),
          '_blank',
          'noopener',
        ),
    },
  };
  void historyTick;
  return (
    <ViewerShell
      id={`viewer:${deckId}`}
      title={document.deck.title}
      count={`${order.length} slides`}
      sections={sections}
      active={activeId}
      modes={['slide']}
      thumb="row"
      hash={false}
      keys="paged"
      onSelect={(id) => {
        editorHandle?.commitText();
        flushHeldBursts();
        setSelection(null);
        setSlideId(id);
      }}
      editor={editor}
      editorChrome="embedded"
    >
      <Stage
        document={document}
        deckId={deckId}
        slideId={activeId}
        assetBase={assetBase(deckId, user, basePath)}
        index={index}
        total={order.length}
        dispatch={dispatch}
        selection={selection}
        onSelectionChange={setSelection}
        onMultiSelectionChange={() => updateSelection((tick) => tick + 1)}
        onCaret={() => updateSelection((tick) => tick + 1)}
        handle={setEditorHandle}
        overlay={(view) => <Overlay view={view} />}
        onError={reportFailure}
        disableFileIntake={disableFileActions}
      />
    </ViewerShell>
  );
}

createRoot(root).render(<App />);
