// Verify the small package and its exact runtime before upload or npm publication.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  CHILD_MODULE,
  RELEASE_FILE,
  RuntimeReleaseSchema,
  RuntimeManifestSchema,
  SERVER_PACKAGE,
  SLIDES_PACKAGE,
  clientArchiveName,
  serverArchiveName,
} from '../packages/slides/src/protocol.ts';
import { SKILLS_REPOSITORY } from '../packages/slides/src/options.ts';

function archivedJson(archive: string, file: string): unknown {
  const result = Bun.spawnSync(['tar', '-xOzf', archive, `package/${file}`], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) throw new Error(`Cannot read ${file} in ${archive}`);
  return JSON.parse(result.stdout.toString());
}

export function slidesArtifactNames(version: string): string[] {
  return [clientArchiveName(version), serverArchiveName(version)].flatMap((name) => [
    name,
    `${name}.sha256`,
  ]);
}

export async function verifySlidesArtifacts(
  directory: string,
  version: string,
  revision: string,
  repository = SKILLS_REPOSITORY,
) {
  const client = join(directory, clientArchiveName(version));
  const server = join(directory, serverArchiveName(version));
  for (const file of [client, server]) {
    const digest = createHash('sha256')
      .update(await readFile(file))
      .digest('hex');
    const expected = (await readFile(`${file}.sha256`, 'utf8')).trim().split(/\s+/);
    if (expected[0] !== digest || expected[1] !== file.split('/').at(-1))
      throw new Error('Slides artifact checksum mismatch');
  }
  const descriptor = RuntimeReleaseSchema.parse(archivedJson(client, 'runtime.json'));
  const digest = createHash('sha256')
    .update(await readFile(server))
    .digest('hex');
  if (
    descriptor.version !== version ||
    descriptor.revision !== revision ||
    descriptor.repository !== repository ||
    descriptor.sha256 !== digest
  )
    throw new Error('Launcher does not pin this exact runtime release');
  const pkg = archivedJson(client, 'package.json') as Record<string, unknown>;
  const runtime = archivedJson(server, 'package.json') as Record<string, unknown>;
  if (
    pkg.name !== SLIDES_PACKAGE ||
    runtime.name !== SERVER_PACKAGE ||
    pkg.version !== version ||
    runtime.version !== version
  )
    throw new Error('Slides package identity mismatch');
  const manifest = RuntimeManifestSchema.parse(archivedJson(server, RELEASE_FILE));
  if (
    manifest.version !== version ||
    manifest.revision !== revision ||
    manifest.runtime.minimumVersion !== descriptor.minimumBunVersion ||
    manifest.entrypoints.childModule !== CHILD_MODULE
  )
    throw new Error('Runtime manifest does not match the launcher');
  return { client, server, descriptor };
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      dir: { type: 'string', default: 'release-out' },
      tag: { type: 'string' },
      revision: { type: 'string' },
    },
  });
  if (!values.tag?.startsWith('v') || !values.revision)
    throw new Error('Expected --tag <v-semver> and --revision <commit>');
  console.log(
    await verifySlidesArtifacts(resolve(values.dir), values.tag.slice(1), values.revision),
  );
}
