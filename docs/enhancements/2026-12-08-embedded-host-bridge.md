---
status: in-progress
created: 2026-12-08
---

# Embedded host bridge

## Goal

Let a same-origin iframe host integrate dbx-slides navigation and appearance
without reading or modifying the editor DOM.

## Scope

Implemented: the same-origin versioned state/request bridge described in
[Editor host bridge](../editor-host-bridge.md), including save-state events and correlated,
deduplicated, cancellable navigation preparation. Parent-managed file UI is also implemented.
Theme commands with host tokens and host-drawn notifications are implemented as well.
The remaining host commands below are not implemented.

- Publish a small, versioned `postMessage` contract for ready, deck selection,
  slide selection, dirty state, and saved state.
- Accept host commands for theme, selected deck, selected slide, focus, and
  presentation mode.
- Validate the sender origin and message schema on both sides.
- Keep the server and editor usable with no host bridge.
- Add browser tests for navigation, teardown, malformed messages, and
  cross-origin refusal.

## Out of scope

- Database credentials or storage configuration.
- Replacing the editor's native routing or action dispatcher.
- Allowing the host to send arbitrary editor actions.
