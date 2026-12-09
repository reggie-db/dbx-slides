// SEP-2640 Beta wire shapes, implemented with the SDK's custom request extension point.
// The installed SDK still negotiates 2025-11-25. This does not implement the newer
// 2026-07-28 base protocol or server/discover. See docs/mcp-skills.md for that boundary.
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  ErrorCode,
  McpError,
  PaginatedRequestSchema,
  RequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { SkillRegistry } from './skills.ts';
import { toJsonSchema } from './tools.ts';

export const SKILLS_EXTENSION = 'io.modelcontextprotocol/skills';
export const SKILLS_CAPABILITY = { [SKILLS_EXTENSION]: { directoryRead: true } };
const CACHE_HINT = { resultType: 'complete', ttlMs: 0, cacheScope: 'public' } as const;
const ListSkillsRequest = PaginatedRequestSchema.extend({ method: z.literal('skills/list') });
const GetSkillRequest = RequestSchema.extend({
  method: z.literal('skills/get'),
  params: RequestSchema.shape.params.unwrap().extend({ uri: z.string() }),
});
const ReadDirectoryRequest = PaginatedRequestSchema.extend({
  method: z.literal('resources/directory/read'),
  params: PaginatedRequestSchema.shape.params.unwrap().extend({ uri: z.string() }),
});
const named = z.strictObject({ name: z.string().min(1) });
const file = named.extend({ path: z.string().min(1) });
const inputs = { list_skills: z.strictObject({}), get_skill: named, read_skill_file: file };
const descriptions: Record<keyof typeof inputs, string> = {
  list_skills:
    'List available authoring skills by name and description. Load only the skill relevant to the task.',
  get_skill:
    'Read a selected skill SKILL.md and its complete file manifest. Supporting files are read on demand.',
  read_skill_file:
    'Read one supporting file using its path relative to the named skill root. Does not execute scripts or edit a deck.',
};
export const SKILL_TOOLS: Tool[] = (Object.keys(inputs) as Array<keyof typeof inputs>).map(
  (name) => ({
    name,
    description: descriptions[name],
    inputSchema: { ...toJsonSchema(inputs[name], 'input'), type: 'object' },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }),
);
const invalid = (error: unknown) =>
  new McpError(ErrorCode.InvalidParams, error instanceof Error ? error.message : String(error));

export function registerSkillMethods(server: Server, registry: Promise<SkillRegistry>): void {
  server.setRequestHandler(ListSkillsRequest, async (request) => {
    if (request.params?.cursor !== undefined) throw invalid(new Error('Unknown skills cursor'));
    return { ...CACHE_HINT, skills: (await registry).list() };
  });
  server.setRequestHandler(GetSkillRequest, async (request) => {
    const loaded = await registry;
    try {
      return { ...CACHE_HINT, skill: loaded.get(request.params.uri) };
    } catch (error) {
      throw invalid(error);
    }
  });
  server.setRequestHandler(ReadDirectoryRequest, async (request) => {
    const loaded = await registry;
    try {
      if (request.params.cursor !== undefined) throw new Error('Unknown directory cursor');
      return { ...CACHE_HINT, resources: loaded.directory(request.params.uri) };
    } catch (error) {
      throw invalid(error);
    }
  });
}

/** Compatibility for tool-only clients, without the native deck-edit approval scope. */
export async function callSkillTool(
  registry: Promise<SkillRegistry>,
  name: string,
  args: unknown,
): Promise<CallToolResult | undefined> {
  if (!Object.hasOwn(inputs, name)) return undefined;
  const loaded = await registry;
  try {
    let output: Record<string, unknown>;
    if (name === 'list_skills') {
      inputs.list_skills.parse(args);
      output = { skills: loaded.summaries() };
    } else {
      const parsed = name === 'get_skill' ? named.parse(args) : file.parse(args);
      const selected = loaded.summaries().find((skill) => skill.name === parsed.name);
      if (!selected) throw new RangeError('Unknown skill name');
      if (name === 'get_skill')
        output = { skill: loaded.get(selected.uri), ...(await loaded.read(selected.uri)) };
      else {
        const { path } = file.parse(args);
        // No URL normalization: the exact manifest is the only readable namespace.
        if (
          path.split('/').some((part) => !part || part === '.' || part === '..') ||
          path.includes('\\')
        )
          throw new RangeError('Invalid relative skill path');
        const uri = `${selected.uri.slice(0, -'SKILL.md'.length)}${path.split('/').map(encodeURIComponent).join('/')}`;
        output = await loaded.read(uri);
      }
    }
    return { content: [{ type: 'text', text: JSON.stringify(output) }], structuredContent: output };
  } catch (error) {
    return {
      isError: true,
      content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
    };
  }
}
