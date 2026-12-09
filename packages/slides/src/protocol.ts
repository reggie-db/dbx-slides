// Serializable contracts shared by the small launcher and the embedded child.
import { z } from 'zod';
import { SkillCommit, SkillRepository, SlidesOptionsSchema } from './options.ts';

export const SLIDES_PACKAGE = '@dbx-tools/slides';
export const SERVER_PACKAGE = '@dbx-tools/slides-server';
export const SERVER_MODULE = 'apps/server/run.mjs';
export const CHILD_MODULE = 'apps/server/child.mjs';
export const PREPARE_MODULE = 'prepare.mjs';
export const READY_FILE = '.runtime-ready.json';
export const RELEASE_FILE = 'release.json';
export const DEPENDENCY_LOCK = 'pnpm-lock.yaml';
export const INSTALL_MARKER = '.slides-install.json';
export const RUNTIME_CACHE_ENV = 'DBX_SLIDES_CACHE_DIR';
export const MINIMUM_BUN_VERSION = '1.4.4';
export const RuntimeReleaseSchema = z.strictObject({
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
  revision: SkillCommit,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  repository: SkillRepository,
  minimumBunVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
});
export type RuntimeRelease = z.infer<typeof RuntimeReleaseSchema>;
export const RuntimeManifestSchema = z.object({
  formatVersion: z.literal(3),
  name: z.literal(SERVER_PACKAGE),
  version: RuntimeReleaseSchema.shape.version,
  revision: RuntimeReleaseSchema.shape.revision,
  runtime: z.object({
    minimumVersion: RuntimeReleaseSchema.shape.minimumBunVersion,
    prepare: z.literal(PREPARE_MODULE),
    ready: z.literal(READY_FILE),
    lockfile: z.literal(DEPENDENCY_LOCK),
  }),
  entrypoints: z.object({ childModule: z.literal(CHILD_MODULE) }),
});
export const RuntimeReadySchema = z.object({
  signature: z.string().regex(/^[a-f0-9]{64}$/),
});
export const serverArchiveName = (version: string) =>
  `${SERVER_PACKAGE.replace('@', '').replace('/', '-')}-${version}.tgz`;
export const clientArchiveName = (version: string) =>
  `${SLIDES_PACKAGE.replace('@', '').replace('/', '-')}-${version}.tgz`;
export const SkillEntrySchema = z.object({
  uri: z.string(),
  frontmatter: z
    .object({ name: z.string().min(1), description: z.string().min(1) })
    .catchall(z.unknown()),
  resources: z.array(
    z.object({ uri: z.string(), digest: z.string(), size: z.number().int().nonnegative() }),
  ),
});
export type SkillEntry = z.infer<typeof SkillEntrySchema>;
export const SkillsResultSchema = z.object({ skills: z.array(SkillEntrySchema) });
export const SkillReadSchema = z.object({
  contents: z.array(
    z.union([
      z.object({ uri: z.string(), mimeType: z.string().optional(), text: z.string() }),
      z.object({ uri: z.string(), mimeType: z.string().optional(), blob: z.string() }),
    ]),
  ),
});
export const ParentMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start'), options: SlidesOptionsSchema }),
  z.object({ type: z.literal('close') }),
  z.object({
    type: z.literal('skills'),
    id: z.number().int(),
    uri: z.string().optional(),
  }),
]);
export const ChildMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), url: z.url() }),
  z.object({
    type: z.literal('error'),
    code: z.enum(['EADDRINUSE', 'EACCES']).optional(),
    message: z.string(),
  }),
  z.object({ type: z.literal('skills'), id: z.number().int(), result: z.unknown() }),
  z.object({ type: z.literal('skills-error'), id: z.number().int() }),
]);
