# @dbx-tools/slides

Options and lazy lifecycle for the embedded dbx-slides server. Requires Bun 1.4.4 or newer.
Importing this package does not download or start the application.

```ts
import { start } from '@dbx-tools/slides';
import { SlidesOptionsSchema } from '@dbx-tools/slides/options';

const options = SlidesOptionsSchema.parse({
  port: 0,
  basePath: '/api/slides/host',
  fileStorageDir: './.slides',
});
const server = await start({ options });
console.log(server.editorUrl, server.mcpUrl, server.mcpPath);
const { skills } = await server.skills();
const instructions = await server.readSkill(skills[0].uri);
await server.close();
```

`start()` also accepts no arguments. Server options use the same defaults as the CLI.
Pass an `AbortSignal` to bind installation and server lifetime to the host. `closed` observes
unexpected exit. `close()` is idempotent; `await using` is supported.
`startupTimeoutMs` defaults to five minutes because a first boot may need a cold GitHub
skills fetch; `shutdownTimeoutMs` defaults to five seconds before forcibly stopping the child.

`init({ cacheDir?, signal? })` prepares the exact runtime pinned by the installed npm version
without starting it. It returns `root`, `entrypoint` and `release`. The default cache is
`~/.dbx-tools/slides/<identity-hash>`. `cacheDir` or `DBX_SLIDES_CACHE_DIR` overrides the
cache root. The hash includes the pinned release descriptor, platform, architecture and
Bun version, so incompatible installations never share a dependency tree.

When the package runs from a dbx-slides source checkout, for example one linked for
development, `init()` and `start()` run that checkout's server source instead of downloading a
release. Restart the host to pick up server or viewer changes.

Installation checks the cache, acquires a location-keyed loqkit portable file lock, checks again,
downloads the GitHub Release asset, verifies SHA-256, rejects unsafe archive entries, prepares
the frozen runtime dependencies, then atomically publishes the staged directory. Incomplete
or mismatched cache metadata fails instead of silently changing versions. A rejected attempt does
not poison subsequent attempts. Runtime versions never follow GitHub's latest release.

The npm package contains no application assets, Sharp, browser automation or server imports.
The GitHub server artifact contains only the embedded server and resources, not the standalone
CLI or full Studio. Starting the server and editing do not require Chrome or Chromium. PPTX and
PDF exports require an installed Chromium or Google Chrome; set `TURBOSLIDE_CHROME` to select an
executable. Browser downloads are disabled unless `TURBOSLIDE_INSTALL_BROWSER=true` is set.
Runtime dependencies, including Playwright and native image dependencies, are installed using the
machine's configured package registry. Skills are loaded by the server from its commit-pinned
cache or GitHub at boot.

`@antfu/install-pkg` (`^2.1.0`) runs the frozen Bun dependency installation in the staged
runtime directory. It does not modify the embedding application's package manifest, lockfile
or `node_modules`. The location lock also covers download verification and atomic publication,
which are outside the package manager's lock.

The CLI `dbx-slides-server` parses the shared schema and calls `start()`. CLI values override
their environment equivalents. Library calls use explicit options rather than inheriting
ambient `DBX_SLIDES_*` configuration. Secrets are passed through IPC, never command arguments.

`@dbx-tools/slides/options` exports the canonical Zod schemas, inferred option types and
environment names. `optionsJsonSchema()` supports configuration generation; custom validation
and normalization remain in the executable Zod schema. `@dbx-tools/slides/command` exposes the
same Fireargs command factory for a native source runner.

`@dbx-tools/slides/embed` exports the browser-safe schemas of the messages an embedding page
exchanges with the frame: appearance tokens and host-drawn notifications. See
[Editor host bridge](https://github.com/reggie-db/dbx-slides/blob/main/docs/editor-host-bridge.md).

The server workspace declares `@dbx-tools/slides: workspace:*` and imports these contracts
directly. The release build compiles that workspace dependency into the heavy artifact.
There are no separately maintained copies of options, validation rules or CLI parsing.

The package is ESM-only and requires Bun for execution. Published JavaScript and declarations
support ESM and bundler resolution; legacy CommonJS `require()` is not a supported entry point.

The embedding host still owns authentication, its same-origin proxy, user identity headers,
storage authorization and mapping the returned local paths into host routes. Skills returned
by the handle use the native read-only registry and do not install global agent skills.
