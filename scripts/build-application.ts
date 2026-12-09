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
import { SKILLS_ENV, SKILLS_REPOSITORY, SkillCommit } from '../packages/mcp/src/skills.ts';
import { DEFAULT_SERVER_DECK } from '../apps/server/src/shared.ts';
import { requireBunVersion, RUNTIME_LOCKFILE, RUNTIME_READY_FILE } from './prepare-runtime.ts';

export const RELEASE_RUNTIME_PACKAGE = 'scripts/runtime-package';
export const SERVER_MODULE = 'apps/server/run.mjs';

/** Build only JavaScript and resources. Native dependencies are installed by the consumer. */
export async function buildApplication(
  bundle: string,
  version: string,
  revision: string,
): Promise<void> {
  SkillCommit.parse(revision);
  const root = resolve(import.meta.dir, '..');
  if (resolve(bundle) === root)
    throw new Error('Cannot build an application over its source checkout');
  const manifest = await Bun.file(join(root, RELEASE_RUNTIME_PACKAGE, 'package.json')).json();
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

  for (const [entry, output] of [
    ['apps/server/src/main.ts', 'apps/server/dist/main.mjs'],
    ['apps/cli/src/main.ts', 'apps/cli/dist/main.mjs'],
    ['scripts/prepare-runtime.ts', 'prepare.mjs'],
  ] as const) {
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
  // Capture reads the shader distribution as files. Ship those resources instead of another install.
  const paper = dirname(
    createRequire(join(root, 'packages/materials/src/capture.ts')).resolve('@paper-design/shaders'),
  );
  cpSync(paper, join(bundle, 'resources/paper'), { recursive: true });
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
    cpSync(join(root, RELEASE_RUNTIME_PACKAGE, name), join(bundle, name));
  }
  // Preserve the CLI's package-version lookup without copying workspace dependencies.
  writeFileSync(join(bundle, 'apps/cli/package.json'), JSON.stringify({ version }));
  for (const name of ['server', 'cli']) {
    const module = `apps/${name}/run.mjs`;
    writeFileSync(
      join(bundle, module),
      `import { fileURLToPath } from 'node:url';
const root = new URL('../../', import.meta.url);
process.env.TURBOSLIDE_PACKAGES_DIR = fileURLToPath(new URL('resources/', root));
process.env.${BROWSER_ASSETS_VARIABLE} = fileURLToPath(new URL('resources/viewer/', root));
process.env.${SKILLS_ENV.commit} ??= ${JSON.stringify(revision)};
process.env.${SKILLS_ENV.repository} ??= ${JSON.stringify(SKILLS_REPOSITORY)};
process.env.TURBOSLIDE_PAPER_DIST = fileURLToPath(new URL('resources/paper/', root));
await import('./dist/main.mjs');
`,
    );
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
        formatVersion: 2,
        name: 'dbx-slides',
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
          cli: 'bin/dbx-slides',
          server: 'bin/dbx-slides-server',
          serverModule: SERVER_MODULE,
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
    options: { out: { type: 'string' }, version: { type: 'string' }, revision: { type: 'string' } },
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
  await buildApplication(resolve(values.out), version, revision);
}
