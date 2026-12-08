import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { Overlay } from '@turboslide/chrome/Overlay';
import { ViewerShell } from '@turboslide/chrome/ViewerShell';
import { usePtShell, usePtStage } from '@turboslide/chrome/shell-context';
import type { EditorShellInput } from '@turboslide/chrome/editor-shell';
import { downloadFromPage, fileNameOf } from '@turboslide/chrome/download';
import '@turboslide/chrome/tokens.css';
import { Editor } from '@turboslide/viewer/Editor';
import type { EditorHandle, EditorProps } from '@turboslide/viewer/Editor';
import { flushHeldBursts, heldBursts } from '@turboslide/viewer/InlineText';
import { measureForCanvas } from '@turboslide/viewer/canvas-measure';
import { cellPointer } from '@turboslide/viewer/Selection';
import type { Selection } from '@turboslide/viewer/Selection';
import { readTheme, useTheme } from '@turboslide/viewer/theme';
import { ACTIONS } from '@turboslide/schema/actions';
import type { ActionId } from '@turboslide/schema/actions';
import { CONVERSION_IDS, toCanvas } from '@turboslide/schema/canvas';
import type { DeckDocument, Slide } from '@turboslide/schema/deck';
import { diffDecks } from '@turboslide/schema/diff';
import { isCanvasSlide, slideBlocks, slideOrder, slideTitle } from '@turboslide/schema/deck';
import type { Mutation } from '@turboslide/schema/mutations';
import { slideFieldOf, slideFieldPath } from '@turboslide/schema/mutations';
import type { BlockSetInput, SlideUpdateInput } from '@turboslide/cli/store-actions';
import { createEditHistory } from '@turboslide/agent/window/history';

import {
  assetBase,
  bundleDownloadPath,
  bundleUploadResponseSchema,
  documentSchema,
  pagePath,
  responseJson,
  serverPath,
  VIEWER_PATHS,
  VIEWER_USER_HEADER,
} from './shared.ts';
import '@turboslide/viewer/Stage.css';
import './editor.css';

const root = document.getElementById('root');
if (root === null) throw new Error('The editor root is missing');
const params = new URL(location.href).searchParams;
const basePath = new URL(document.baseURI).pathname;
const routePath = (route: string): string => serverPath(route, basePath);
const deckId = params.get('deck')!;
const user = root.dataset.user;
if (user === undefined) throw new Error('The editor identity is missing');
const initialSlide = Math.max(1, Number.parseInt(params.get('slide') ?? '1', 10) || 1);
const query = new URLSearchParams({ deck: deckId });
const identityHeaders = { [VIEWER_USER_HEADER]: user };

async function measuredCanvasSlide(document: DeckDocument, slide: Slide): Promise<Slide | null> {
  if (isCanvasSlide(slide)) return slide;
  const boxes = await measureForCanvas(document, slide, readTheme(), {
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
  const theme = useTheme();
  return <Editor {...props} stageSize={stageSize} narrow={narrow} theme={theme} />;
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
  const pending = useRef(0);
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  const history = useRef(createEditHistory());
  const [historyTick, updateHistory] = useState(0);

  const reportFailure = useCallback((error: unknown) => {
    failed.current = error instanceof Error ? error.message : String(error);
    setFailure(failed.current);
  }, []);

  const refresh = useCallback(async () => {
    const response = await fetch(`${routePath(VIEWER_PATHS.document)}?${query}`, {
      headers: identityHeaders,
    });
    const loaded = documentSchema.parse(await responseJson(response));
    current.current = loaded;
    setDocument(loaded);
    return loaded;
  }, []);

  useEffect(() => {
    void refresh().catch(reportFailure);
  }, [refresh, reportFailure]);

  const executeAction = useCallback(
    async (id: ActionId, input: unknown, recordHistory: boolean) => {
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
        return result;
      } catch (error) {
        reportFailure(error);
        const loaded = await refresh().catch(() => null);
        if (loaded && loaded.deck.revision !== before.deck.revision) {
          history.current.clear();
          updateHistory((tick) => tick + 1);
        }
        throw error;
      }
    },
    [refresh, reportFailure],
  );

  const enqueue = useCallback((run: () => Promise<unknown>) => {
    pending.current += 1;
    const operation = tail.current.then(run).finally(() => {
      pending.current -= 1;
    });
    tail.current = operation.catch(() => undefined);
    return operation;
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

  if (failure && !document)
    return (
      <div role="alert" className="editor-error">
        {failure}
      </div>
    );
  if (!document || !activeId) return <div className="editor-loading">Opening presentation…</div>;

  const editor: EditorShellInput = {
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
    uploadBundle: async (file) =>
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
    <>
      {failure && (
        <div role="alert" className="editor-error">
          {failure}
        </div>
      )}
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
        />
      </ViewerShell>
    </>
  );
}

createRoot(root).render(<App />);
