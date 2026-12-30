// The MCP server over the action table (SPEC 7.3). It is a wrapper: tools come from deriveTools
// over the dispatcher the transport hands in, every call goes through dispatcher.dispatch (which
// validates the input against the action's Zod schema and the output against its output schema),
// resources read from a DeckSource, and the one prompt is deck_review. The low-level Server is
// used rather than McpServer so the tool list is exactly the derivation, with the JSON Schema
// from z.toJSONSchema and an outputSchema on every tool.
import { readFile } from 'node:fs/promises';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
  SubscribeRequestSchema,
  UnsubscribeRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import type { ActionContext, Dispatcher } from '@turboslide/agent/dispatch';
import type { ActionId } from '@turboslide/schema/actions';
import { MCP_TARGET_ARGUMENT, mcpTargetSchema } from '@turboslide/schema/actions';
import type { Author } from '@turboslide/schema/mutations';
import {
  DECK_ASSIST_PROMPT,
  DECK_REVIEW_PROMPT,
  deckAssistPrompt,
  deckReviewPrompt,
} from './prompts.ts';
import {
  INBOX_URI,
  RESOURCE_TEMPLATES,
  ResourceNotFoundError,
  commentsUri,
  manifestUri,
  parseResourceUri,
  presenceUri,
  readResource,
  staticResources,
} from './resources.ts';
import type { DeckSource } from './resources.ts';
import { loadSkills } from './skills.ts';
import type { SkillRegistry } from './skills.ts';
import {
  callSkillTool,
  registerSkillMethods,
  SKILLS_CAPABILITY,
  SKILL_TOOLS,
} from './skill-protocol.ts';
import {
  deriveTools,
  imagePathsOf,
  renderMimeType,
  toolError,
  toolResult,
  withoutGeometry,
} from './tools.ts';
import type { ToolEntry, ToolImage } from './tools.ts';

export const SERVER_NAME = 'turboslide';

/** The default cap on images in one tool result; the rest are reachable through deck://render. */
export const DEFAULT_MAX_IMAGES = 12;

/** JSON-RPC error code for a missing resource (MCP specification, resources/read). */
export const RESOURCE_NOT_FOUND = -32002;

export type McpServerOptions = {
  dispatcher: Dispatcher;
  /** Boot-loaded skills shared across sessions; omitted uses the source tree or release pin. */
  skills?: Promise<SkillRegistry>;
  /** Resolve a per-call native target within the same trusted identity. Never changes the session. */
  resolveTarget?: (deckId: string) => Promise<{ dispatcher: Dispatcher; deckDir?: string }>;
  source: DeckSource;
  author: Author;
  /** The deck directory the dispatcher's handlers work on; passed through in the action context. */
  deckDir?: string;
  version?: string;
  maxImages?: number;
  /**
   * Reads the bytes of an image an action output names. The CLI reads files; the studio's render
   * outputs name facade URLs (/api/render/...) and its reader asks the worker for the PNG.
   */
  readImage?: (path: string) => Promise<Uint8Array>;
  /** Diagnostics, written to stderr by the CLI. */
  log?: (line: string) => void;
  /**
   * The tools this caller may never call, decided from what the caller is and not from any deck
   * (the studio's API key scopes and admin flag, server/agent-gate.ts toolRefusalFor): the error a
   * call answers, or undefined for a tool it may call. tools/list leaves a refused tool out, and a
   * call to one answers that error as a tool error, never "Unknown tool". Absent, every
   * implemented tool is listed (the CLI's stdio server acts for the checkout's holder).
   */
  refuse?: (action: ActionId, tool: string) => Error | undefined;
};

export type CreatedServer = {
  server: Server;
  /** The tools served on tools/list, in table order: the implemented ones `refuse` lets through. */
  tools: ToolEntry[];
  /** Full MCP catalog, including read-only skill discovery tools. */
  catalogTools: Tool[];
  /** The action context every dispatch receives. */
  context: ActionContext;
  /** The URIs clients subscribed to (SPEC-3 3.7 g), for tests and the manifest. */
  subscriptions: () => string[];
};

const INSTRUCTIONS = [
  'Turboslide MCP: edit decks as typed documents. Read deck_get_info first, then deck_get_slide for the slide you touch and keep its revision. Omitted targetDeck uses the session default.',
  'To work on a created or different deck, pass its id as targetDeck on every tool call, including deck_get_info and final checks. Creation does not change the session default. Never use an unrelated bound deck as staging.',
  'Every write takes the baseRevision you read and returns the normalized result; a stale revision is refused with a 409 error body that carries the current revision, so re-read and retry once.',
  'Render tools return the images as image content beside the JSON; the latest render of any slide is also deck://render/<slideId>/<theme>, and the contact sheet with its cell map is deck://sheet/<theme>.',
  'deck_lint returns Finding[]; a severity 3 finding blocks the ship step. The deck_review prompt holds the judge lens instructions.',
  'Skills are discoverable with list_skills or skill://index.json. Read the selected SKILL.md with get_skill, then supporting files with read_skill_file or resources/read. Skill reads do not authorize edits or execute scripts.',
  'The product page is /home and the agent guide is /llms.txt.',
].join(' ');

async function loadImages(
  paths: ReadonlyArray<string>,
  maxImages: number,
  readImage: (path: string) => Promise<Uint8Array>,
  log?: (line: string) => void,
): Promise<{ images: ToolImage[]; omitted: number; missing: string[] }> {
  const images: ToolImage[] = [];
  const missing: string[] = [];
  for (const path of paths.slice(0, maxImages)) {
    try {
      const bytes = await readImage(path);
      images.push({ data: Buffer.from(bytes).toString('base64'), mimeType: renderMimeType(bytes) });
    } catch (error) {
      missing.push(path);
      log?.(
        `mcp: image ${path} could not be read: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return { images, omitted: Math.max(0, paths.length - maxImages), missing };
}

/** Builds the server; connect it with serveStdio (or any SDK transport). */
export function createMcpServer(options: McpServerOptions): CreatedServer {
  const { dispatcher, source, log } = options;
  const skills = options.skills ?? loadSkills();
  // Surface boot failures through discovery without an unhandled promise rejection.
  void skills.catch(() => {});
  const maxImages = options.maxImages ?? DEFAULT_MAX_IMAGES;
  const readImage =
    options.readImage ?? (async (path: string) => new Uint8Array(await readFile(path)));
  const context: ActionContext = { author: options.author, deckDir: options.deckDir };
  // The list is this server's own: deriveTools shares each tool definition across the process
  // (tools.ts toolEntry), and the filter by the caller runs here, per server, so one caller's list
  // is never served to another.
  const implemented = deriveTools((id) => dispatcher.has(id));
  const refused = new Map<string, Error>();
  for (const entry of implemented) {
    const error = options.refuse?.(entry.action, entry.name);
    if (error !== undefined) refused.set(entry.name, error);
  }
  const tools = implemented.filter((entry) => !refused.has(entry.name));
  const catalogTools = [...tools.map((entry) => entry.tool), ...SKILL_TOOLS];
  const byName = new Map(implemented.map((entry) => [entry.name, entry]));

  const server = new Server(
    { name: SERVER_NAME, title: 'Turboslide', version: options.version ?? '0.0.0' },
    {
      // resources/subscribe and notifications/resources/updated (SPEC-3 3.7 g, 3.10)
      capabilities: {
        tools: {},
        resources: { subscribe: true, listChanged: true },
        prompts: {},
        extensions: SKILLS_CAPABILITY,
      },
      instructions: INSTRUCTIONS,
    },
  );

  registerSkillMethods(server, skills);

  // the subscriptions: a URI the client asked to follow; the source's change reports are matched
  // against them and the bound deck's aliases (deck://comments for deck://<id>/comments)
  const subscribed = new Set<string>();
  const aliasesOf = (uri: string): string[] => {
    const parsed = parseResourceUri(uri);
    if (parsed === undefined) return [uri];
    switch (parsed.kind) {
      case 'comments':
        return [commentsUri(source.deckId), 'deck://comments'];
      case 'presence':
        return [presenceUri(source.deckId), 'deck://presence'];
      case 'manifest':
        return [manifestUri(source.deckId), 'deck://manifest'];
      case 'inbox':
        return [INBOX_URI];
      default:
        return [uri];
    }
  };
  server.setRequestHandler(SubscribeRequestSchema, (request) => {
    const uri = request.params.uri;
    if (parseResourceUri(uri) === undefined)
      throw new McpError(RESOURCE_NOT_FOUND, `Resource not found: ${uri}`);
    for (const alias of aliasesOf(uri)) subscribed.add(alias);
    return {};
  });
  server.setRequestHandler(UnsubscribeRequestSchema, (request) => {
    for (const alias of aliasesOf(request.params.uri)) subscribed.delete(alias);
    return {};
  });
  let stopWatching: (() => void) | undefined;
  if (source.subscribe !== undefined) {
    stopWatching = source.subscribe((uris) => {
      // one notification per changed resource, under its canonical URI, when any alias is subscribed
      const hit = new Set<string>();
      for (const changed of uris) {
        const aliases = aliasesOf(changed);
        if (aliases.some((alias) => subscribed.has(alias))) hit.add(aliases[0] ?? changed);
      }
      for (const uri of hit) {
        void server.sendResourceUpdated({ uri }).catch((error: unknown) => {
          log?.(
            `mcp: resources/updated for ${uri} was not delivered: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
      }
    });
    const previousClose = server.onclose;
    server.onclose = () => {
      stopWatching?.();
      stopWatching = undefined;
      previousClose?.();
    };
  }

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    await skills;
    return { tools: catalogTools };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
    const skillResult = await callSkillTool(
      skills,
      request.params.name,
      request.params.arguments ?? {},
    );
    if (skillResult) return skillResult;
    const entry = byName.get(request.params.name);
    if (entry === undefined)
      throw new McpError(ErrorCode.InvalidParams, `Unknown tool "${request.params.name}"`);
    const refusal = refused.get(entry.name);
    if (refusal !== undefined) {
      log?.(`mcp: ${entry.action} refused for this caller: ${refusal.message}`);
      return toolError(entry.action, refusal);
    }
    const args = request.params.arguments ?? {};
    try {
      const parsedTarget = mcpTargetSchema.safeParse(args[MCP_TARGET_ARGUMENT]);
      if (!parsedTarget.success) throw new TypeError('Invalid targetDeck: expected a deck slug');
      const { [MCP_TARGET_ARGUMENT]: _target, ...actionArgs } = args;
      const targetId = parsedTarget.data ?? undefined;
      let target = { dispatcher, deckDir: options.deckDir };
      if (targetId !== undefined && targetId !== source.deckId) {
        if (options.resolveTarget === undefined)
          throw new TypeError('This server does not support another targetDeck');
        const resolved = await options.resolveTarget(targetId);
        target = { dispatcher: resolved.dispatcher, deckDir: resolved.deckDir };
      }
      if (!target.dispatcher.has(entry.action))
        throw new TypeError('Action unavailable on targetDeck');
      const output = await target.dispatcher.dispatch(entry.action, actionArgs, {
        ...context,
        deckDir: target.deckDir,
      });
      if (!entry.returnsImages) return toolResult(entry, output);
      const loaded = await loadImages(
        imagePathsOf(entry.action, output),
        maxImages,
        readImage,
        log,
      );
      const notes: string[] = [];
      if (loaded.omitted > 0)
        notes.push(
          `${loaded.omitted} image(s) omitted beyond the first ${maxImages}; read deck://render/<slideId>/<theme> for the rest.`,
        );
      if (loaded.missing.length > 0)
        notes.push(
          `${loaded.missing.length} image file(s) could not be read: ${loaded.missing.join(', ')}`,
        );
      return toolResult(
        entry,
        withoutGeometry(entry.action, output),
        loaded.images,
        notes.length > 0 ? notes.join(' ') : undefined,
      );
    } catch (error) {
      log?.(
        `mcp: ${entry.action} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return toolError(entry.action, error);
    }
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      ...(await skills).resources(),
      ...staticResources({
        id: source.deckId,
        slides: await source.slides(),
        comments: source.comments !== undefined,
        presence: source.presence !== undefined,
        inbox: source.inbox !== undefined,
      }),
    ],
  }));

  server.setRequestHandler(ListResourceTemplatesRequestSchema, () => ({
    resourceTemplates: RESOURCE_TEMPLATES,
  }));

  const lint = dispatcher.has('lint.run')
    ? () => dispatcher.dispatch('lint.run', { slideIds: 'all', layers: 'both' }, context)
    : undefined;

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const uri = request.params.uri;
    if (uri.startsWith('skill://')) {
      const loaded = await skills;
      try {
        return await loaded.read(uri);
      } catch (error) {
        throw new McpError(
          ErrorCode.InvalidParams,
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    const parsed = parseResourceUri(uri);
    if (parsed === undefined) throw new McpError(RESOURCE_NOT_FOUND, `Resource not found: ${uri}`);
    try {
      return await readResource(uri, parsed, {
        source,
        lint,
        readFile: readImage,
        readJson: async (path) => JSON.parse(await readFile(path, 'utf8')) as unknown,
      });
    } catch (error) {
      if (error instanceof ResourceNotFoundError)
        throw new McpError(RESOURCE_NOT_FOUND, error.message);
      throw error;
    }
  });

  server.setRequestHandler(ListPromptsRequestSchema, () => ({
    prompts: [DECK_REVIEW_PROMPT, DECK_ASSIST_PROMPT],
  }));

  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    if (
      request.params.name !== DECK_REVIEW_PROMPT.name &&
      request.params.name !== DECK_ASSIST_PROMPT.name
    )
      throw new McpError(ErrorCode.InvalidParams, `Unknown prompt "${request.params.name}"`);
    const manifest = (await source.manifest()) as { id?: unknown; revision?: unknown } | null;
    const revision = typeof manifest?.revision === 'number' ? manifest.revision : 0;
    try {
      if (request.params.name === DECK_ASSIST_PROMPT.name)
        return deckAssistPrompt(request.params.arguments ?? {}, { id: source.deckId, revision });
      return deckReviewPrompt(request.params.arguments ?? {}, { id: source.deckId, revision });
    } catch (error) {
      if (error instanceof RangeError) throw new McpError(ErrorCode.InvalidParams, error.message);
      throw error;
    }
  });

  return { server, tools, catalogTools, context, subscriptions: () => [...subscribed] };
}
