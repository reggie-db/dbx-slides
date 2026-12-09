---
name: dbx-slides-api
description: Discover and call dbx-slides actions through MCP, HTTP or the native CLI. Use for typed reads, revisioned writes, leases, error handling and capability discovery without depending on an open editor page.
---

# dbx-slides API

The native action table owns schemas and behavior. Discover the connected server's tool names.

## Discovery

1. MCP: use the host-provided connection, or `turboslide mcp --deck <dir>` over stdio.
   Streamable HTTP uses the configured `/mcp` endpoint and initialization/session headers.
   `tools/list` is the capability check; unlisted tools may be unavailable or unauthorized.
2. HTTP: use the configured service origin and base path. `GET /api/agent`,
   `GET /api/actions/<id>`, `/openapi.json` and `/llms.txt` expose contracts where supported.
   An embedding host selects the address; do not assume port 4321 or an upstream website.
3. CLI: `turboslide info --json` reads a local deck selected with `--deck <dir>`.
4. Read [references/actions.md](references/actions.md) for actions, transports and CLI/MCP names.
   Discover the runtime schema before use;
   not every deployment implements every transport or action.

## Target and write protocol

- When the discovered schema supports `targetDeck`, pass the intended deck id on every
  deck-specific MCP call, then confirm it with `deck_get_info({ targetDeck })` before writing.
  Creation does not change the bound session. Unknown or inaccessible targets fail; never
  fall back to the default. Resources/subscriptions can remain bound to the session default.
- Read the target slide and current revision. Use `block.set` for one property or `slide.update`
  for a supported same-slide mutation batch; preserve ids, required fields and unrelated `ext`.
- Send `baseRevision` on revisioned writes. Await each write and use its normalized returned
  state and revision for the next. A stale revision is 409: reread, reconcile, then retry once.
- Use `slide.lease` when supported before a sequence of slide edits. A conflicting lease is
  409 unless `force` is explicitly authorized. Do not bypass another author's lease by default.
- HTTP actions use `POST /api/actions/<id>?deck=<id>` with one JSON object and the required
  bearer credentials. `x-turboslide-author: agent:<runId>` labels a run; it does not grant identity.
  Discover body limits and author policy from the actual deployment.
- For HTTP writes whose contract supports `Idempotency-Key`, use one new key per intended write
  and reuse that key with the identical body after a timeout. Otherwise inspect state first.
- Unknown fields fail with `unknown_field` and a pointer. A 403, 410 or unsupported action is
  not repaired by retrying unchanged input. MCP refusals have `isError`; check before continuing.

The embedded `/editor?deck=<id>` page has no `window.turboslide.studio` adapter.
Use native MCP/HTTP actions; do not assume full Studio page tools are available.

## Completion

A write response confirms a saved revision, not a verified deck. Use `dbx-slides-authoring`
for multi-step orchestration and `dbx-slides-verify` before reporting the final result.
