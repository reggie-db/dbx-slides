#!/usr/bin/env bun
// Both artifacts are derived from one source revision; the small package pins the heavy asset.
import { createHash } from 'node:crypto';
import { chmod, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildApplication } from './build-application.ts';
import {
  MINIMUM_BUN_VERSION,
  RuntimeReleaseSchema,
  SLIDES_PACKAGE,
  clientArchiveName,
  serverArchiveName,
} from '../packages/slides/src/protocol.ts';
import { SKILLS_REPOSITORY, SkillCommit } from '../packages/slides/src/options.ts';

const root = resolve(import.meta.dir, '..');
async function run(args: string[], cwd: string): Promise<string> {
  const child = Bun.spawn(args, { cwd, stdout: 'pipe', stderr: 'inherit' });
  const output = await new Response(child.stdout).text();
  if ((await child.exited) !== 0) {
    if (output) console.error(output);
    throw new Error(`Package command failed: ${args[0]}`);
  }
  return output.trim();
}

export async function buildSlidesPackage(out: string, version: string, revision: string) {
  SkillCommit.parse(revision);
  RuntimeReleaseSchema.shape.version.parse(version);
  await mkdir(out, { recursive: true });
  await run(['bun', 'run', 'typecheck:server'], root);
  const staging = join(out, 'npm-staging');
  await rm(staging, { recursive: true, force: true });
  const server = join(staging, 'package');
  const client = join(staging, 'client');
  await mkdir(server, { recursive: true });
  await mkdir(client, { recursive: true });
  await buildApplication(server, version, revision, true);
  const archive = join(out, serverArchiveName(version));
  await run(
    [
      'tar',
      '--no-xattrs',
      ...(process.platform === 'darwin' ? ['--no-mac-metadata'] : []),
      '-czf',
      archive,
      '-C',
      staging,
      'package',
    ],
    root,
  );
  const sha256 = createHash('sha256')
    .update(await readFile(archive))
    .digest('hex');
  await writeFile(`${archive}.sha256`, `${sha256}  ${serverArchiveName(version)}\n`);
  const descriptor = RuntimeReleaseSchema.parse({
    version,
    revision,
    sha256,
    repository: SKILLS_REPOSITORY,
    minimumBunVersion: MINIMUM_BUN_VERSION,
  });
  await writeFile(join(client, 'runtime.json'), JSON.stringify(descriptor, null, 2) + '\n');
  const pkg = await Bun.file(join(root, 'packages/slides/package.json')).json();
  const catalog = (await Bun.file(join(root, 'package.json')).json()).workspaces.catalog;
  const exports = Object.fromEntries(
    Object.entries(pkg.exports as Record<string, string>).map(([key, value]) => [
      key,
      value.startsWith('./src/')
        ? {
            types: value.replace('./src/', './dist/').replace('.ts', '.d.ts'),
            default: value.replace('./src/', './dist/').replace('.ts', '.js'),
          }
        : value,
    ]),
  );
  await writeFile(
    join(client, 'package.json'),
    JSON.stringify(
      {
        ...pkg,
        name: SLIDES_PACKAGE,
        version,
        scripts: undefined,
        devDependencies: undefined,
        exports,
        dependencies: Object.fromEntries(
          Object.entries(pkg.dependencies).map(([name, value]) => [
            name,
            value === 'catalog:' ? catalog[name] : value,
          ]),
        ),
      },
      null,
      2,
    ) + '\n',
  );
  for (const file of ['README.md'])
    await cp(join(root, 'packages/slides', file), join(client, file));
  await cp(join(root, 'LICENSE'), join(client, 'LICENSE'));
  await mkdir(join(client, 'dist'), { recursive: true });
  // Preserve module boundaries so importing options cannot load the installer or native runtime.
  for (const entry of [
    'options',
    'embed',
    'protocol',
    'command',
    'cli',
    'slides',
    'install',
    'runtime',
    'bin',
  ]) {
    const source = join(root, 'packages/slides/src', `${entry}.ts`);
    const text = await Bun.file(source).text();
    const js =
      (entry === 'bin' ? '#!/usr/bin/env bun\n' : '') +
      new Bun.Transpiler({ loader: 'ts', target: 'bun' })
        .transformSync(text)
        .replaceAll(/(from |import\()(['"])(\.\/[^'"]+)\.ts\2/g, '$1$2$3.js$2');
    await writeFile(join(client, 'dist', `${entry}.js`), js);
    const declarations = await readFile(
      join(root, 'packages/slides/dist/types/src', `${entry}.d.ts`),
      'utf8',
    );
    await writeFile(
      join(client, 'dist', `${entry}.d.ts`),
      declarations
        .replaceAll(/(from |import\()(['"])(\.\/[^'"]+)\.ts\2/g, '$1$2$3.js$2')
        .replaceAll(/^\/\/# sourceMappingURL=.*$/gm, ''),
    );
  }
  await chmod(join(client, 'dist/bin.js'), 0o755);
  const tarball = await run(
    ['bun', 'pm', 'pack', '--ignore-scripts', '--quiet', '--destination', out],
    client,
  );
  if (tarball.split('/').at(-1) !== clientArchiveName(version))
    throw new Error('Unexpected launcher archive name');
  const clientArchive = join(out, clientArchiveName(version));
  const clientDigest = createHash('sha256')
    .update(await readFile(clientArchive))
    .digest('hex');
  await writeFile(`${clientArchive}.sha256`, `${clientDigest}  ${clientArchiveName(version)}\n`);
  return { archive, client: join(out, tarball.split('/').at(-1)!), descriptor };
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      out: { type: 'string', default: 'release-out' },
      version: { type: 'string' },
      revision: { type: 'string' },
    },
  });
  if (!values.version || !values.revision) throw new Error('Expected --version and --revision');
  console.log(await buildSlidesPackage(resolve(values.out), values.version, values.revision));
}
