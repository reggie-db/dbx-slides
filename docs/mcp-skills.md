# Skills over MCP

The native MCP server serves every skill in the repository's `skills/` directory.
All fork skill names and URIs use the `dbx-slides-` prefix. The registry reads names and
descriptions from `SKILL.md`; it does not maintain
a second content catalog. Skills and their supporting files are read-only resources, not deck
actions. They do not execute scripts, grant permissions or bypass the native dispatcher.

Start with `dbx-slides-authoring` for deck selection, template/brand reuse and ordered writes.
It routes to the API, creation, presentation-design, business-value and verification skills
as needed. See the [skill catalog](../skills/README.md).

The upstream Studio browser skill is removed from this fork's skill tree and discovery surfaces.
dbx-tools launches the Bun server's lightweight `/editor?deck=<id>` page, not `apps/studio`.
That editor does not expose the full Studio's `window.turboslide.studio` adapter. Removing the
skill does not remove either application's editor code or change its native action contracts.
Full Studio browser documentation remains part of that application's docs, not an installed skill.

## Discovery and progressive loading

One boot-loaded registry backs three surfaces:

| Surface            | Discovery                                  | Read                                                                 |
| ------------------ | ------------------------------------------ | -------------------------------------------------------------------- |
| Extension methods  | `skills/list`, `skills/get` with `{ uri }` | `resources/read`, optional `resources/directory/read` with `{ uri }` |
| Ordinary resources | `resources/list`, `skill://index.json`     | `skill://<name>/SKILL.md` and supporting file URIs                   |
| Tool-only clients  | `list_skills`                              | `get_skill` with `{ name }`, `read_skill_file` with `{ name, path }` |

`list_skills` and the index contain only names, descriptions and entrypoint URIs. Select a skill,
read its `SKILL.md`, then request the referenced catalog, card, recipe or asset as needed.
`get_skill` includes the entrypoint content and file manifest. The extension's `skills/get`
returns metadata and the manifest only. Supporting file paths are relative to the skill root.
Binary resources use MCP base64 blob content; text resources return their text unchanged.

The file manifest includes SHA-256 digests and byte sizes for every file. The registry checks
those bytes on read. Unknown files, path traversal, URL aliases and symlinks are refused.
Duplicate names and invalid skills fail loading rather than shadowing another skill.
Publication enforces the Beta limits of 512 files and 16 MiB per skill.

### Protocol compatibility

The server advertises `extensions["io.modelcontextprotocol/skills"]` with `directoryRead: true`.
The methods follow the released [Skills Beta specification](https://github.com/modelcontextprotocol/ext-skills/blob/main/specification/beta/skills.mdx):
entries contain verbatim frontmatter and complete file manifests; directory reads return direct
children; successful extension results include `resultType`, `ttlMs` and `cacheScope`.
The discovery freshness hint is zero, because another server can serve a different commit under
the same URI. Content digests still allow client-side file reuse.

SEP-2640 is Final; the extension itself is Beta. The published Beta targets base protocol
`2026-07-28` and discovery through `server/discover`. The installed TypeScript SDK 1.31.0 still
negotiates `2025-11-25`, supports extension capabilities and custom request handlers, but does not
implement that newer base protocol or publish Skills request schemas. This implementation uses
those SDK extension points on the existing initialized session. It accepts the session's legacy
request metadata rather than requiring the newer per-request client metadata. It is not a full
`2026-07-28` protocol implementation. Ordinary resources and the read-only tools work without
client extension support. Clients still own approval, activation and content verification.

## Source and commit selection

Source checkouts read the canonical `skills/` directory directly by default. Release archives do
not contain a second skill snapshot. The application builder records its exact Git commit in
`release.json` under `entrypoints.skills` and sets that pin as the release launcher's default.
The first boot checks the cache and downloads a missing snapshot. Subsequent processes check
the completed snapshot's manifest and reuse it without fetching the remote repository.

Both the Bun server and stdio command accept:

| CLI option            | Environment variable           | Meaning                                                                                 |
| --------------------- | ------------------------------ | --------------------------------------------------------------------------------------- |
| `--skills-commit`     | `DBX_SLIDES_SKILLS_COMMIT`     | Full 40-character Git commit SHA                                                        |
| `--skills-repository` | `DBX_SLIDES_SKILLS_REPOSITORY` | GitHub `owner/repository`, default `reggie-db/dbx-slides`                               |
| `--skills-cache-dir`  | `DBX_SLIDES_SKILLS_CACHE_DIR`  | Cache root, default `$XDG_CACHE_HOME/dbx-slides/skills` or `~/.cache/dbx-slides/skills` |

CLI values override their environment equivalents. A repository override requires a commit.
Branches, tags and abbreviated hashes are rejected. A source override selects that repository's
whole `skills/` snapshot, not an overlay that silently replaces individual installed skills.
For this repository, that snapshot includes all namespaced fork skills together.
An older explicitly selected commit can still expose its older names or Studio skill;
existing immutable caches are not renamed or edited. Use a commit containing the new skill tree.
The Studio HTTP surface supports the same environment settings. Production Studio builds embed
the full build stamp for skill loading; a production build without that stamp must set the
commit environment option. An abbreviated footer stamp is not a valid skill pin.

```sh
bun run server --skills-commit <full-reviewed-sha> --port 4321
bun apps/cli/src/main.ts mcp --deck ./decks/my-deck --skills-commit <full-reviewed-sha>
```

The library API `startServer` accepts `skillsCommit`, `skillsRepository` and `skillsCacheDir`.
MCP factories share the boot promise across sessions; configured fetch failures happen before
readiness and never fall back to a different commit or the local checkout. The release launcher
is the owner of the build-commit default; consumers importing source modules use the source
default unless they pass a pin.

## Installation and cache lifecycle

The dependency is `skills` with the same `^1` range used by dbx-tools. The frozen lockfile selects
its public `resolveSource`, `installSkills` and `getSupportedAgents` APIs. The library owns Git
fetching, immutable-ref checkout, skill discovery and copying. The server verifies the returned
checkout commit, installs all skills into the neutral `universal` target inside a temporary
cache directory, and atomically publishes that completed installation. Telemetry is disabled.
No CLI subprocess writes into MCP stdout. No skill scripts are executed.

Snapshots live at `<cache>/<owner>/<repository>/<commit>/`. Global or project agent skill
installations are never changed. The downloaded source clone is disposed after installation;
only the cached installation remains. Different pins coexist so content can be updated without
an engine release. Review compatibility before using skill content from another engine revision.

Cache entries are immutable. An invalid existing snapshot fails loading with its path rather
than being replaced underneath another process. Stop affected servers, remove only that commit's
cache directory, and boot again to refetch it. Removing an unused commit directory evicts it;
there is no background refresh, moving-branch lookup or automatic cache pruning.
