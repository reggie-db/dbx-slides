// Read-only publication of repository Agent Skills. Content lives in the source tree or a
// commit-keyed installation, never in a second maintained catalog (docs/mcp-skills.md).
import { createHash } from 'node:crypto';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReadResourceResult, Resource } from '@modelcontextprotocol/sdk/types.js';
import { getSupportedAgents, installSkills, resolveSource } from 'skills';
import { parseDocument } from 'yaml';
import { z } from 'zod';

export const SKILLS_ENV = {
  commit: 'DBX_SLIDES_SKILLS_COMMIT',
  repository: 'DBX_SLIDES_SKILLS_REPOSITORY',
  cacheDir: 'DBX_SLIDES_SKILLS_CACHE_DIR',
} as const;
export const SKILLS_REPOSITORY = 'reggie-db/dbx-slides';
export const SkillCommit = z
  .string()
  .regex(/^[a-f0-9]{40}$/i, 'Expected a full Git commit SHA')
  .transform((value) => value.toLowerCase());
export const SkillRepository = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9_.-]+$/, 'Expected GitHub owner/repository')
  .refine((value) => !['.', '..'].includes(value.split('/')[1]!), 'Invalid GitHub repository')
  .transform((value) => value.toLowerCase());
export const SkillEntry = z.object({
  uri: z.string(),
  frontmatter: z
    .object({ name: z.string().min(1), description: z.string().min(1) })
    .catchall(z.unknown()),
  resources: z.array(
    z.object({ uri: z.string(), digest: z.string(), size: z.number().int().nonnegative() }),
  ),
});
export type SkillEntry = z.infer<typeof SkillEntry>;
export const SkillSourceInput = z.object({
  skillsCommit: SkillCommit.optional(),
  skillsRepository: SkillRepository.optional(),
  skillsCacheDir: z.string().min(1).optional(),
});
export type SkillSourceOptions = z.input<typeof SkillSourceInput>;
export const SKILL_INDEX_URI = 'skill://index.json';
const SOURCE_SKILLS = fileURLToPath(new URL('../../../skills/', import.meta.url));
const CACHE_MARKER = '.skills-ready.json';
const MAX_FILES = 512;
const MAX_BYTES = 16 * 1024 * 1024;
const MIME: Record<string, string> = {
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.ts': 'text/typescript',
  '.js': 'text/javascript',
  '.txt': 'text/plain',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.py': 'text/x-python',
  '.sh': 'text/x-shellscript',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.pdf': 'application/pdf',
};
const digest = (bytes: Uint8Array) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const mimeType = (file: string) => MIME[extname(file)] ?? 'application/octet-stream';
const within = (root: string, file: string) => file === root || file.startsWith(`${root}${sep}`);
const skillUri = (name: string, path: string) =>
  `skill://${name}/${path.split('/').map(encodeURIComponent).join('/')}`;

export class SkillRegistry {
  private readonly files = new Map<
    string,
    { path: string; root: string; digest: string; size: number }
  >();
  private readonly entries: SkillEntry[] = [];
  private readonly directories = new Map<string, Resource[]>();

  static async open(directory: string): Promise<SkillRegistry> {
    const root = await realpath(directory);
    const discovered = await resolveSource(root, {
      config: { telemetry: false },
      includeInternal: true,
      fullDepth: true,
      onWarning: (warning) => {
        throw warning;
      },
    });
    const registry = new SkillRegistry();
    try {
      for (const skill of discovered.skills) {
        if (skill.duplicates?.length) throw new Error(`Duplicate skill name: ${skill.name}`);
        if (skill.path === undefined) throw new Error('A skill must have a local path');
        const skillRoot = resolve(root, skill.path);
        if (!within(root, skillRoot) || (await realpath(skillRoot)) !== skillRoot)
          throw new Error('Skill directory escapes its source or is a symlink');
        const text = await readFile(join(skillRoot, 'SKILL.md'), 'utf8');
        const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
        if (!match) throw new Error(`Missing skill frontmatter: ${skill.name}`);
        const document = parseDocument(match[1]!, { uniqueKeys: true });
        if (document.errors.length) throw document.errors[0];
        const frontmatter = SkillEntry.shape.frontmatter.parse(
          document.toJS({ maxAliasCount: 50 }),
        );
        if (
          frontmatter.name !== basename(skillRoot) ||
          frontmatter.name !== skill.name ||
          !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(frontmatter.name)
        )
          throw new Error(`Skill name must match its directory: ${skill.name}`);
        const entry: SkillEntry = {
          uri: skillUri(skill.name, 'SKILL.md'),
          frontmatter,
          resources: [],
        };
        let bytes = 0;
        const walk = async (folder: string): Promise<void> => {
          const children: Resource[] = [];
          for (const child of (await readdir(folder, { withFileTypes: true })).sort((a, b) =>
            a.name.localeCompare(b.name),
          )) {
            const path = join(folder, child.name);
            const rel = relative(skillRoot, path).split(sep).join('/');
            const uri = skillUri(skill.name, rel);
            if (child.isSymbolicLink()) throw new Error(`Symlink in skill: ${rel}`);
            if (child.isDirectory()) {
              children.push({ uri, name: child.name, mimeType: 'inode/directory' });
              await walk(path);
            } else if (child.isFile()) {
              const size = (await lstat(path)).size;
              bytes += size;
              if (entry.resources.length >= MAX_FILES || bytes > MAX_BYTES)
                throw new Error(`Skill exceeds MCP resource limits: ${skill.name}`);
              const content = await readFile(path);
              if (content.length !== size) throw new Error('Skill content changed while indexing');
              const resource = { uri, digest: digest(content), size: content.length };
              entry.resources.push(resource);
              registry.files.set(uri, { ...resource, path, root: skillRoot });
              children.push({ uri, name: child.name, mimeType: mimeType(path) });
            } else throw new Error(`Unsupported skill file: ${rel}`);
          }
          const rel = relative(skillRoot, folder).split(sep).join('/');
          registry.directories.set(
            rel ? skillUri(skill.name, rel) : `skill://${skill.name}`,
            children,
          );
        };
        await walk(skillRoot);
        registry.entries.push(entry);
      }
      registry.entries.sort((a, b) => a.uri.localeCompare(b.uri));
      return registry;
    } finally {
      await discovered.dispose();
    }
  }

  list(): SkillEntry[] {
    return structuredClone(this.entries);
  }
  get(uri: string): SkillEntry {
    const entry = this.entries.find((candidate) => candidate.uri === uri);
    if (!entry) throw new RangeError('Unknown skill URI');
    return structuredClone(entry);
  }
  directory(uri: string): Resource[] {
    const children = this.directories.get(uri);
    if (!children) throw new RangeError('Unknown skill directory URI');
    return structuredClone(children);
  }
  summaries() {
    return this.entries.map(({ uri, frontmatter: { name, description } }) => ({
      name,
      description,
      uri,
    }));
  }
  resources(): Resource[] {
    return [
      {
        uri: SKILL_INDEX_URI,
        name: 'Available skills',
        mimeType: 'application/json',
        description:
          'Skill names and descriptions. Load a selected SKILL.md and its supporting files on demand.',
      },
      ...this.entries.map(({ uri, frontmatter }) => ({
        uri,
        name: frontmatter.name,
        description: frontmatter.description,
        mimeType: 'text/markdown',
      })),
    ];
  }
  async read(uri: string): Promise<ReadResourceResult> {
    if (uri === SKILL_INDEX_URI)
      return {
        contents: [
          { uri, mimeType: 'application/json', text: JSON.stringify({ skills: this.summaries() }) },
        ],
      };
    const file = this.files.get(uri);
    if (!file) throw new RangeError('Unknown skill resource URI');
    // Exact manifest lookups reject traversal and URL aliases. Recheck filesystem boundaries
    // and bytes so replacement after boot cannot serve a symlink or stale manifest content.
    const path = await realpath(file.path);
    if (path !== file.path || !within(file.root, path))
      throw new Error('Skill resource path changed');
    const bytes = await readFile(path);
    if (bytes.length !== file.size || digest(bytes) !== file.digest)
      throw new Error('Skill resource content changed; restart to refresh the registry');
    const type = mimeType(path);
    const text =
      type.startsWith('text/') ||
      ['application/json', 'application/yaml', 'image/svg+xml'].includes(type);
    return {
      contents: [
        text
          ? { uri, mimeType: type, text: bytes.toString('utf8') }
          : { uri, mimeType: type, blob: bytes.toString('base64') },
      ],
    };
  }
}

const bootLoads = new Map<string, Promise<SkillRegistry>>();

/** One immutable registry per source per process, shared by all authenticated MCP sessions. */
export function loadSkills(
  options: SkillSourceOptions = {},
  env: NodeJS.ProcessEnv = process.env,
): Promise<SkillRegistry> {
  const input = SkillSourceInput.parse({
    skillsCommit: options.skillsCommit ?? env[SKILLS_ENV.commit],
    skillsRepository: options.skillsRepository ?? env[SKILLS_ENV.repository],
    skillsCacheDir: options.skillsCacheDir ?? env[SKILLS_ENV.cacheDir],
  });
  const repository = input.skillsRepository ?? SKILLS_REPOSITORY;
  const cache = resolve(
    input.skillsCacheDir ??
      join(env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'dbx-slides', 'skills'),
  );
  const sha = input.skillsCommit;
  if (sha === undefined && input.skillsRepository !== undefined)
    throw new TypeError('A GitHub skills repository requires a full skills commit');
  const key = JSON.stringify([repository, sha, cache]);
  let loaded = bootLoads.get(key);
  if (!loaded) {
    loaded =
      sha === undefined ? SkillRegistry.open(SOURCE_SKILLS) : cachedSkills(repository, sha, cache);
    bootLoads.set(key, loaded);
    void loaded.catch(() => {
      bootLoads.delete(key);
    });
  }
  return loaded;
}

async function cachedSkills(
  repository: string,
  commit: string,
  cache: string,
): Promise<SkillRegistry> {
  const parent = join(cache, repository.toLowerCase());
  const destination = join(parent, commit);
  const agent = getSupportedAgents().find(({ id }) => id === 'universal');
  if (!agent) throw new Error('The skills package must support the universal target');
  const readCache = async () => {
    const marker: unknown = JSON.parse(await readFile(join(destination, CACHE_MARKER), 'utf8'));
    const registry = await SkillRegistry.open(join(destination, agent.projectSkillsDir));
    if (JSON.stringify(marker) !== JSON.stringify({ repository, commit, skills: registry.list() }))
      throw new Error('Incomplete or changed skills cache');
    return registry;
  };
  try {
    await lstat(destination);
    // Existing snapshots are immutable. Do not remove a corrupt or concurrently changing
    // snapshot under another process; report it instead of silently switching content.
    return await readCache();
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT')
      throw new Error(`Invalid skills cache at ${destination}; remove that snapshot and retry`, {
        cause: error,
      });
  }
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, `.${commit}-`));
  try {
    const source = await resolveSource(`https://github.com/${repository}/tree/${commit}/skills`, {
      ref: commit,
      config: { telemetry: false },
      includeInternal: true,
      onWarning: (warning) => {
        throw warning;
      },
    });
    try {
      if (source.source.commit?.toLowerCase() !== commit)
        throw new Error('Downloaded skill source did not resolve to the pinned commit');
      const installed = await installSkills(source, {
        cwd: staging,
        agents: [agent.id],
        scope: 'project',
        mode: 'copy',
        lockfile: false,
        telemetry: false,
        duplicates: 'error',
        symlinks: 'reject',
        onWarning: (warning) => {
          throw warning;
        },
      });
      if (
        installed.failed.length ||
        installed.skipped.length ||
        installed.installed.length !== source.skills.length
      )
        throw new Error('Pinned skills installation was incomplete');
    } finally {
      await source.dispose();
    }
    const registry = await SkillRegistry.open(join(staging, agent.projectSkillsDir));
    await writeFile(
      join(staging, CACHE_MARKER),
      JSON.stringify({ repository, commit, skills: registry.list() }),
    );
    // Atomic publication. A concurrent boot can win, but cannot be overwritten or removed.
    try {
      await rename(staging, destination);
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !('code' in error) ||
        !['EEXIST', 'ENOTEMPTY'].includes(String(error.code))
      )
        throw error;
    }
    return await readCache();
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
