# Editor host bridge

The standalone server editor publishes a version 1 `postMessage` bridge when it runs in an
iframe. The parent and iframe must share an origin. No SSE connection, server-side waiter or
additional authentication token is required. HTTP actions remain the document write API.

`--disable-file-actions` (`DBX_SLIDES_DISABLE_FILE_ACTIONS=true`) lets the parent own
presentation selection, title and inbound file intake. The editor keeps editing, native autosave,
undo and available exports. Unsupported operations such as Import slides are hidden regardless of
this option. File paste, file drop and file-picker activation are blocked;
ordinary text and native slide/object clipboard operations remain available. This setting
does not disable HTTP actions or bundle upload endpoints.

The embedded editor hides menu commands whose direct-server handlers are unavailable, including
Import slides. JPEG and PNG downloads are also hidden because the render action returns filesystem
paths rather than browser download URLs. The PowerPoint menu downloads in editable-text mode by
default; Download options still offers Pictures mode. Editable mode retains some graphics as images.
Web page download builds a standalone HTML file in a caller- and deck-scoped export directory;
its HTTP and MCP `build.run` input still requires `out`, but this server does not write to that
caller-supplied path. The result path is valid only through the scoped export download endpoint.
The server supports `includeNotes`, `includeSkipped` and `budgetMB` and rejects `quality`.

## Events

Install the parent's message listener before assigning the iframe's `src`. The editor sends
`ready` once per mount, followed by `state` events when loading, pending writes, held text bursts
or save errors change. An event contains:

```json
{
  "channel": "dbx-slides",
  "version": 1,
  "type": "state",
  "scope": {
    "instanceId": "<new id for each editor mount>",
    "basePath": "/api/slides/host/",
    "deckId": "dbx-tools",
    "user": "person@example.com"
  },
  "state": {
    "ready": true,
    "dirty": false,
    "saving": false,
    "error": null,
    "revision": 202
  }
}
```

`dirty` includes held text, queued writes and failed writes. `saving` indicates queued or
in-flight HTTP operations, not a guarantee of persistence. A successful response refreshes the
document before reporting its revision. `ready` is false until a document has loaded.

The parent must check `event.origin === location.origin`,
`event.source === iframe.contentWindow`, the channel and version. Retain the scope received
in `ready`; replace it after an iframe reload. Use the complete scope in requests. The editor
rejects malformed messages, unknown fields, wrong versions, other windows, other origins and
scope mismatches. Responses use the exact same origin, never `*`.

## Requests

Send a unique id for each operation:

```js
iframe.contentWindow.postMessage(
  {
    channel: 'dbx-slides',
    version: 1,
    type: 'request',
    id: crypto.randomUUID(),
    scope,
    method: 'prepare-navigation',
  },
  location.origin,
);
```

Methods:

- `get-state`: return the current state without changing the document.
- `prepare-navigation`: commit the current text session, flush held text and wait for the
  current save queue to settle, including writes appended while waiting.

The response contains the same channel, version, scope and id, `type: "response"`, a `state`
snapshot, and one status:

- `ok`: the request completed. For `prepare-navigation`, the document was ready and had no
  pending or failed saves when the response was formed.
- `blocked`: a flush failed or the state is not safe to leave.
- `cancelled`: the parent cancelled this pending request.
- `busy`: 64 requests are already pending.

Duplicate ids with the same method do not start a second flush. A completed response is replayed
for a duplicate. At most 64 request entries are retained; completed entries can be evicted.
Do not reuse an id for a fresh state read or another method.

To cancel waiting, send `{ channel, version: 1, type: 'cancel', id, scope }`.
Cancellation sends a correlated `cancelled` response and suppresses the later flush response.
It does not undo or cancel writes already submitted. Destroying the iframe disposes its bridge.
The parent should apply its own request timeout and ignore replies after its timeout or teardown.

## Appearance

These messages are separate from the versioned channel above and carry no scope. The parent posts
them to the frame after it loads, and again whenever the frame is replaced or the theme changes.
The viewer and the editor both accept them. `@dbx-tools/slides/embed` exports their Zod schemas
and types; it imports only Zod, so a browser bundle can use it.

```js
iframe.contentWindow.postMessage(
  {
    type: 'dbx-slides:theme',
    theme: 'light',
    tokens: {
      fontFamily: '"DM Sans", sans-serif',
      fontStylesheets: ['/fonts/dm-sans.css'],
      radius: '8px',
      primary: '#ff3621',
      primaryForeground: '#ffffff',
      notificationBackground: '#1b3139',
      notificationForeground: '#ffffff',
      errorBackground: '#98102a',
      errorForeground: '#ffffff',
    },
  },
  location.origin,
);
```

`tokens` is optional, and so is each of its fields:

| Field                                                                    | Applies to                                                                    |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `fontFamily`, `headingFontFamily`, `monoFontFamily`                      | Text and controls, titles, code                                               |
| `fontStylesheets`                                                        | Stylesheets that declare those faces; the frame does not inherit the parent's |
| `radius`                                                                 | Buttons, fields, menus, dialogs and notifications                             |
| `background`, `foreground`, `muted`, `mutedForeground`, `border`         | The surfaces around the slides                                                |
| `primary`, `primaryForeground`                                           | Filled buttons                                                                |
| `notificationBackground`, `notificationForeground`, `notificationBorder` | Notifications                                                                 |
| `errorBackground`, `errorForeground`                                     | Error notifications                                                           |

Send resolved values. A `var()` of the parent does not exist inside the frame and is ignored, as is
any value the browser rejects. Each message replaces the previous tokens, so send the full set for
light and again for dark; a message without `tokens` restores the built-in look. Slides always keep
the deck's own colors and typefaces. The viewer has no filled buttons, code text or error plate, so
it ignores `primary`, `muted`, `monoFontFamily` and the error fields. For rules the tokens do not
cover, use the server's `headerStyle` option.

`foreground` colors body text and enabled menu and toolbar controls. `mutedForeground` colors
secondary labels, placeholders and supporting icons; it does not dim enabled controls.

## Notifications

The frame draws its own notifications by default. To draw them in the parent, for example as
toasts, send:

```js
iframe.contentWindow.postMessage(
  { type: 'dbx-slides:notifications', mode: 'host' },
  location.origin,
);
```

`mode: 'native'` switches back. In host mode the frame draws no notification and posts these
instead:

```json
{
  "type": "dbx-slides:notification",
  "id": "<unique per notification>",
  "status": "working",
  "text": "Preparing your PowerPoint file",
  "persistent": true
}
```

- `status` is `info`, `working`, `success` or `error`.
- A repeated `id` updates the same notification. An export sends `working`, then `success` or
  `error`, under one id.
- `persistent` means keep it until it is updated or dismissed. Otherwise close it after a few
  seconds.
- `actionLabel`, when present, names one button such as Undo or Retry.
- `{ "type": "dbx-slides:notification-dismiss", "id": "..." }` closes a notification that no longer
  applies.

Report what the person did with
`{ type: 'dbx-slides:notification-response', id, response: 'action' | 'dismiss' }`. The parent does
not need to report a notification that timed out. As with the bridge, check `event.origin` and
`event.source` before handling a message.

With a toast library that updates by id, such as Sonner:

```ts
import { SlidesNotificationEventSchema } from '@dbx-tools/slides/embed';

window.addEventListener('message', (event) => {
  if (event.source !== iframe.contentWindow || event.origin !== location.origin) return;
  const message = SlidesNotificationEventSchema.safeParse(event.data).data;
  if (!message) return;
  if (message.type === 'dbx-slides:notification-dismiss') {
    toast.dismiss(message.id);
    return;
  }
  const { id, status, text, actionLabel, persistent } = message;
  const respond = (response: 'action' | 'dismiss') =>
    iframe.contentWindow?.postMessage(
      { type: 'dbx-slides:notification-response', id, response },
      location.origin,
    );
  const show = status === 'working' ? toast.loading : toast[status];
  show(text, {
    id,
    duration: persistent ? Infinity : 5000,
    action: actionLabel ? { label: actionLabel, onClick: () => respond('action') } : undefined,
    onDismiss: () => respond('dismiss'),
  });
});
```

Messages shown inside a dialog or panel, such as the progress line of Download options, stay there.

## Navigation and reload warnings

Before changing the selected presentation, replacing the iframe or leaving a parent-controlled
route, request `prepare-navigation`. Proceed on `ok`. On `blocked`, the parent can show its
own error/confirmation UI, remain on the presentation, or retry with a new id. Keep the editor
inactive while completing navigation so new edits do not race the state snapshot.

This bridge does not replace browser `beforeunload` for a real reload, tab close or navigation
outside the parent's control. Browsers do not provide an asynchronous custom-dialog replacement
at that point. The native warning remains when changes are pending or have failed. A parent
must not treat an unacknowledged request as permission to discard changes.
