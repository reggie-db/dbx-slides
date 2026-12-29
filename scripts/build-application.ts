import { chmodSync, cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';

import {
  BROWSER_ASSETS_VARIABLE,
  BRAND_CSS_FILE,
  buildEditorAssets,
  VIEWER_RUNTIME_FILE,
} from '../apps/server/src/browser-assets.ts';
import {
  EMBEDDED_RUNTIME_ENV,
  RELEASE_SKILLS_ENV,
  SKILLS_ENV,
  SKILLS_REPOSITORY,
  SkillCommit,
} from '../packages/slides/src/options.ts';
import { CHILD_MODULE, SERVER_PACKAGE } from '../packages/slides/src/protocol.ts';
import { DEFAULT_SERVER_DECK } from '../apps/server/src/shared.ts';
import { packageTemplates } from './build-templates.ts';
import { requireBunVersion, RUNTIME_LOCKFILE, RUNTIME_READY_FILE } from './prepare-runtime.ts';

export const RELEASE_RUNTIME_PACKAGE = 'scripts/runtime-package';
export const EMBED_RUNTIME_PACKAGE = 'scripts/embed-runtime-package';
export const SERVER_MODULE = 'apps/server/run.mjs';

/** Build only JavaScript and resources. Native dependencies are installed by the consumer. */
export async function buildApplication(
  bundle: string,
  version: string,
  revision: string,
  serverOnly = false,
): Promise<void> {
  SkillCommit.parse(revision);
  const root = resolve(import.meta.dir, '..');
  if (resolve(bundle) === root)
    throw new Error('Cannot build an application over its source checkout');
  const runtimePackage = serverOnly ? EMBED_RUNTIME_PACKAGE : RELEASE_RUNTIME_PACKAGE;
  const manifest = await Bun.file(join(root, runtimePackage, 'package.json')).json();
  const catalog = (await Bun.file(join(root, 'package.json')).json()).workspaces;
  const minimumVersion = catalog.catalog['bun-types'] as string;
  requireBunVersion(Bun.version, minimumVersion);
  for (const [name, dependencyVersion] of Object.entries(manifest.dependencies)) {
    const expected = name === 'jsdom' ? catalog.catalogs.sanitizer.jsdom : catalog.catalog[name];
    if (dependencyVersion !== expected)
      throw new Error(`Update the runtime package and lockfile for ${name}`);
  }
  // Remove snapshots left by an older build into the same generated output directory.
  rmSync(join(bundle, 'skills'), { recursive: true, force: true });
  const browser = join(bundle, 'resources/viewer');
  mkdirSync(browser, { recursive: true });
  await buildEditorAssets(browser);
  // Transpile once while assembling the release, not while importing the server.
  await Bun.write(
    join(browser, VIEWER_RUNTIME_FILE),
    new Bun.Transpiler({ loader: 'ts', target: 'browser' }).transformSync(
      await Bun.file(join(root, 'packages/viewer/standalone/runtime.ts')).text(),
    ),
  );
  cpSync(join(root, 'packages/chrome/src/brand.css'), join(browser, BRAND_CSS_FILE));

  const entries = [
    ['apps/server/src/main.ts', 'apps/server/dist/main.mjs'],
    ['apps/server/src/child.ts', 'apps/server/dist/child.mjs'],
    ['apps/cli/src/main.ts', 'apps/cli/dist/main.mjs'],
    ['scripts/prepare-runtime.ts', 'prepare.mjs'],
  ] as const;
  for (const [entry, output] of entries.filter(
    ([entry]) =>
      !serverOnly || !['apps/server/src/main.ts', 'apps/cli/src/main.ts'].includes(entry),
  )) {
    const result = await Bun.build({
      entrypoints: [join(root, entry)],
      target: 'bun',
      format: 'esm',
      packages: 'bundle',
      external: Object.keys(manifest.dependencies),
      outdir: dirname(join(bundle, output)),
      naming: output.split('/').at(-1),
      splitting: false,
      minify: false,
    });
    if (!result.success) throw new AggregateError(result.logs, `Cannot bundle ${entry}`);
  }
  for (const [source, destination] of [
    ['packages/theme/src/gt-ink-paper', 'resources/theme/src/gt-ink-paper'],
    ['packages/theme/assets', 'resources/theme/assets'],
    ['packages/fonts/assets', 'resources/fonts/assets'],
    ['packages/fonts/export', 'resources/fonts/export'],
    ['packages/fonts/src/inter.css', 'resources/fonts/src/inter.css'],
    [
      'packages/export/src/calibration/calibration.json',
      'resources/export/src/calibration/calibration.json',
    ],
    [DEFAULT_SERVER_DECK, DEFAULT_SERVER_DECK],
    ['LICENSE', 'LICENSE'],
    ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'],
  ] as const) {
    const target = join(bundle, destination);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(root, source), target, { recursive: true });
  }
  // deck.create and template.list read this folder beside the bundled deck. Only the neutral
  // templates ship; decks/templates also holds a third party's brand deck.
  const templates = join(bundle, 'decks/templates');
  rmSync(templates, { recursive: true, force: true });
  packageTemplates(join(bundle, 'decks'));
  // Capture reads the shader distribution as files. Ship those resources instead of another install.
  if (!serverOnly) {
    const paper = dirname(
      createRequire(join(root, 'packages/materials/src/capture.ts')).resolve(
        '@paper-design/shaders',
      ),
    );
    cpSync(paper, join(bundle, 'resources/paper'), { recursive: true });
  }
  mkdirSync(join(bundle, 'contracts'), { recursive: true });
  for (const name of [
    'describe.json',
    'manifest.json',
    'mcp-tools.json',
    'openapi.json',
    'llms.txt',
    'llms-full.txt',
  ]) {
    cpSync(join(root, 'packages/agent/generated', name), join(bundle, 'contracts', name));
  }
  for (const name of ['package.json', RUNTIME_LOCKFILE]) {
    cpSync(join(root, runtimePackage, name), join(bundle, name));
  }
  if (serverOnly) {
    rmSync(join(bundle, 'pnpm-lock.yaml'), { force: true });
    cpSync(join(root, runtimePackage, 'pnpm-lock.yaml'), join(bundle, 'pnpm-lock.yaml'));
    writeFileSync(
      join(bundle, 'package.json'),
      JSON.stringify(
        {
          ...manifest,
          version,
          private: false,
          files: [
            'apps',
            'resources',
            'decks',
            'contracts',
            'prepare.mjs',
            'release.json',
            'pnpm-lock.yaml',
            'LICENSE',
            'THIRD_PARTY_NOTICES.md',
          ],
        },
        null,
        2,
      ),
    );
  }
  // Preserve the CLI's package-version lookup without copying workspace dependencies.
  if (!serverOnly)
    writeFileSync(join(bundle, 'apps/cli/package.json'), JSON.stringify({ version }));
  for (const [name, module, entry] of [
    ['server', 'apps/server/run.mjs', './dist/main.mjs'],
    ['cli', 'apps/cli/run.mjs', './dist/main.mjs'],
    ['child', CHILD_MODULE, './dist/child.mjs'],
  ]) {
    if (serverOnly && name !== 'child') continue;
    writeFileSync(
      join(bundle, module),
      `import { fileURLToPath } from 'node:url';
const root = new URL('../../', import.meta.url);
process.env.${EMBEDDED_RUNTIME_ENV.packages} = fileURLToPath(new URL('resources/', root));
process.env.${BROWSER_ASSETS_VARIABLE} = fileURLToPath(new URL('resources/viewer/', root));
process.env.${RELEASE_SKILLS_ENV} = ${JSON.stringify(revision)};
process.env.${SKILLS_ENV.repository} ??= ${JSON.stringify(SKILLS_REPOSITORY)};
${serverOnly ? '' : "process.env.TURBOSLIDE_PAPER_DIST = fileURLToPath(new URL('resources/paper/', root));"}
await import('${entry}');
`,
    );
    if (name === 'child') continue;
    const bin = join(bundle, 'bin', name === 'server' ? 'dbx-slides-server' : 'dbx-slides');
    mkdirSync(dirname(bin), { recursive: true });
    writeFileSync(
      bin,
      `#!/bin/sh\nset -eu\nroot="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"\nexec bun "$root/${module}" "$@"\n`,
    );
    chmodSync(bin, 0o755);
  }
  await Bun.write(
    join(bundle, 'release.json'),
    JSON.stringify(
      {
        formatVersion: serverOnly ? 3 : 2,
        name: serverOnly ? SERVER_PACKAGE : 'dbx-slides',
        version,
        revision,
        runtime: {
          name: 'bun',
          minimumVersion,
          dependencies: 'package.json',
          lockfile: RUNTIME_LOCKFILE,
          prepare: 'prepare.mjs',
          ready: RUNTIME_READY_FILE,
        },
        entrypoints: {
          ...(!serverOnly
            ? {
                cli: 'bin/dbx-slides',
                server: 'bin/dbx-slides-server',
                serverModule: SERVER_MODULE,
              }
            : {}),
          childModule: CHILD_MODULE,
          defaultDeck: DEFAULT_SERVER_DECK,
          skills: { repository: SKILLS_REPOSITORY, commit: revision },
        },
        contracts: {
          describe: 'contracts/describe.json',
          manifest: 'contracts/manifest.json',
          mcpTools: 'contracts/mcp-tools.json',
          openapi: 'contracts/openapi.json',
          llms: 'contracts/llms.txt',
          llmsFull: 'contracts/llms-full.txt',
        },
        mcp: {
          runtimeSchemaDialect: 'http://json-schema.org/draft-07/schema#',
          repeatedInputSchemas: 'ref',
        },
      },
      null,
      2,
    ) + '\n',
  );
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      out: { type: 'string' },
      version: { type: 'string' },
      revision: { type: 'string' },
      'server-only': { type: 'boolean' },
    },
    strict: true,
  });
  if (!values.out) throw new Error('Expected --out <directory>');
  const root = resolve(import.meta.dir, '..');
  let revision = values.revision;
  if (!revision) {
    const result = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { cwd: root, stderr: 'inherit' });
    if (result.exitCode !== 0) throw new Error('Cannot resolve the checkout revision');
    revision = result.stdout.toString().trim();
  }
  const pkg: { version: string } = await Bun.file(join(root, 'package.json')).json();
  const version = values.version ?? `${pkg.version}-dev`;
  await buildApplication(resolve(values.out), version, revision, values['server-only'] === true);
}
