# Embed the native editor

Use the public `ViewerShell` composition. Do not import `EditorShell`, `ToolbarTail`, or another
private source path, and do not hide the full shell with CSS selectors.

```tsx
import { ViewerShell } from '@turboslide/chrome/ViewerShell';
import { Editor } from '@turboslide/viewer/Editor';

<ViewerShell {...shell} editor={editor} editorChrome="formatting">
  <Editor {...stage} />
</ViewerShell>;
```

`editorChrome="formatting"` keeps:

- The native slide canvas and editing gestures.
- Contextual formatting controls derived from the current selection and caret marks.
- Formatting pickers and the Format options panel.
- Snackbar feedback for refused or failed writes.

It omits the title and brand row, menu bar, general toolbar controls, filmstrip, speaker notes,
source drawer, pointer control, access request, and Hide the menus control from the DOM. The root
is stamped with `data-editor-chrome="formatting"` for integration tests. The default composition
is `editorChrome="full"`.

The host remains responsible for the live `EditorShellInput`: document, slide id, revision,
selection, editor handle, `dispatch`, and optional `commit`. Refresh the document and revision
after a write in the same way as the full editor. The chrome choice is a supported layout and
visibility boundary, not an authorization layer; enforce any action restrictions in the host's
dispatcher and capabilities.
