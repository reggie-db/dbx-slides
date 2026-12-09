import { z } from 'zod';
import { deckSchema, slideSchema } from '@turboslide/schema/deck';

export const VIEWER_PATHS = {
  viewer: '/',
  editor: '/editor',
  document: '/api/document',
  actions: '/api/actions/',
  mcp: '/mcp',
  health: '/health',
  bundleUpload: '/api/decks/bundle',
  assets: '/deck-assets/',
  editorScript: '/editor.js',
  editorCss: '/editor.css',
  themeCss: '/viewer-theme.css',
} as const;

/** URL mount accepted by the standalone server, without selectors or traversal. */
export const basePathSchema = z
  .string()
  .regex(/^(?:\/[A-Za-z0-9_-]+)*\/?$/)
  .describe('Same-origin HTTP mount path, such as /api/slides/host (defaults to /)');

export function normalizeBasePath(basePath = ''): string {
  return basePathSchema.parse(basePath).replace(/\/$/, '');
}

export function serverPath(path: string, basePath = ''): string {
  return `${normalizeBasePath(basePath)}${path}`;
}

/** Bundled seed deck for the standalone server and managed consumers. */
export const DEFAULT_SERVER_DECK = 'decks/dbx-tools';

export const DEFAULT_VIEWER_USER = 'local-editor';
export const VIEWER_USER_HEADER = 'x-turboslide-user';
export const viewerUserSchema = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9.@+_-]{0,253}$/,
    'user must be 1 to 254 letters, numbers, dots, at signs, plus signs, underscores or hyphens',
  );

export type ViewerIdentity = {
  user: string;
  principalId: string;
};

export function viewerIdentity(value: string | null | undefined): ViewerIdentity {
  const user = viewerUserSchema.parse(value ?? DEFAULT_VIEWER_USER);
  return { user, principalId: `local:${user}` };
}

export const documentSchema = z.object({
  deck: deckSchema,
  slides: z.record(z.string(), slideSchema),
});
export const bundleUploadResponseSchema = z.object({ id: deckSchema.shape.id });

export function pagePath(
  mode: 'viewer' | 'editor',
  deck: string,
  slide = 1,
  user = DEFAULT_VIEWER_USER,
  options: { present?: boolean; basePath?: string } = {},
): string {
  const path = serverPath(VIEWER_PATHS[mode], options.basePath);
  const search = new URLSearchParams({
    deck,
    slide: String(slide),
    user: viewerUserSchema.parse(user),
  });
  if (mode === 'viewer' && options.present === true) search.set('present', '1');
  const href = `${path}?${search}`;
  return mode === 'viewer' ? `${href}#${slide}` : href;
}

export function assetBase(deck: string, user = DEFAULT_VIEWER_USER, basePath = ''): string {
  return `${serverPath(VIEWER_PATHS.assets, basePath)}${encodeURIComponent(viewerUserSchema.parse(user))}/${encodeURIComponent(deck)}/`;
}

export function bundleDownloadPath(
  deck: string,
  user = DEFAULT_VIEWER_USER,
  basePath = '',
): string {
  return `${serverPath('/api/decks/', basePath)}${encodeURIComponent(deck)}/bundle?${new URLSearchParams(
    {
      user: viewerUserSchema.parse(user),
    },
  )}`;
}

export async function responseJson(response: Response): Promise<unknown> {
  const value: unknown = await response.json();
  if (!response.ok) {
    const error = z.object({ error: z.object({ message: z.string() }) }).safeParse(value);
    throw new Error(
      error.success ? error.data.error.message : `Request failed (${response.status})`,
    );
  }
  return value;
}
