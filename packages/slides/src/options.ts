// Canonical startup contracts. No server, filesystem, native modules or downloads.
import { z } from 'zod';
import { f } from 'fireargs';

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

export const SkillSourceInput = z.object({
  skillsCommit: SkillCommit.optional(),
  skillsRepository: SkillRepository.optional(),
  skillsCacheDir: z.string().min(1).optional(),
});
export type SkillSourceOptions = z.input<typeof SkillSourceInput>;
/** Dedicated application schema, independent of the connecting database identity. */
export const DEFAULT_POSTGRES_BLOB_SCHEMA = 'dbx_slides';

/** PostgreSQL schema selected by the host application, never a user namespace. */
export const PostgresBlobSchemaName = z
  .string()
  .trim()
  .regex(/^[A-Za-z_][A-Za-z0-9_$]{0,62}$/)
  .describe('Dedicated PostgreSQL schema shared across application storage identities');

export const HeaderContentInput = z.object({
  headerStyle: z.array(z.string()).optional(),
  headerStyleFile: z.array(z.string().min(1)).optional(),
  headerScript: z.array(z.string()).optional(),
  headerScriptFile: z.array(z.string().min(1)).optional(),
});

export type HeaderContentOptions = z.infer<typeof HeaderContentInput>;

export const VIEWER_PATHS = {
  viewer: '/',
  editor: '/editor',
  document: '/api/document',
  actions: '/api/actions/',
  mcp: '/mcp',
  health: '/health',
  bundleUpload: '/api/decks/bundle',
  exportFile: '/api/export-file',
  export: '/api/export/',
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

/** Bundled seed deck for the standalone server and managed consumers. */
export const DEFAULT_SERVER_DECK = 'decks/dbx-tools';
/** The release pins skills to its source commit; source starts resolve a local directory. */
export const EMBEDDED_RUNTIME_ENV = {
  packages: 'TURBOSLIDE_PACKAGES_DIR',
  browserAssets: 'DBX_SLIDES_BROWSER_ASSETS',
} as const;
export const RELEASE_SKILLS_ENV = 'DBX_SLIDES_RELEASE_SKILLS_COMMIT';

export const SERVER_ENV = {
  deck: 'DBX_SLIDES_DECK',
  skillsCommit: SKILLS_ENV.commit,
  skillsRepository: SKILLS_ENV.repository,
  skillsCacheDir: SKILLS_ENV.cacheDir,
  port: 'DBX_SLIDES_PORT',
  basePath: 'DBX_SLIDES_BASE_PATH',
  fileStorageDir: 'DBX_SLIDES_FILE_STORAGE_DIR',
  disableFileActions: 'DBX_SLIDES_DISABLE_FILE_ACTIONS',
  headerStyle: 'DBX_SLIDES_HEADER_STYLE',
  headerStyleFile: 'DBX_SLIDES_HEADER_STYLE_FILE',
  headerScript: 'DBX_SLIDES_HEADER_SCRIPT',
  headerScriptFile: 'DBX_SLIDES_HEADER_SCRIPT_FILE',
  postgresConnectionUri: 'DBX_SLIDES_POSTGRES_CONNECTION_URI',
  postgresSchema: 'DBX_SLIDES_POSTGRES_SCHEMA',
  postgresConnectionEndpoint: 'DBX_SLIDES_POSTGRES_CONNECTION_ENDPOINT',
  postgresConnectionBearerToken: 'DBX_SLIDES_POSTGRES_CONNECTION_BEARER_TOKEN',
  postgresConnectionBearerTokenFile: 'DBX_SLIDES_POSTGRES_CONNECTION_BEARER_TOKEN_FILE',
} as const;

export const SlidesOptionsSchema = z
  .object({
    skillsCommit: f
      .option({ env: SERVER_ENV.skillsCommit })
      .schema(SkillSourceInput.shape.skillsCommit)
      .describe('Load skills from this full GitHub commit SHA (release default: build commit)'),
    skillsRepository: f
      .option({ env: SERVER_ENV.skillsRepository })
      .schema(SkillSourceInput.shape.skillsRepository)
      .describe('GitHub owner/repository for pinned skills (default: reggie-db/dbx-slides)'),
    skillsCacheDir: f
      .option({ env: SERVER_ENV.skillsCacheDir })
      .schema(SkillSourceInput.shape.skillsCacheDir)
      .describe('Commit-keyed skill cache directory; never installs global agent skills'),
    deck: f
      .option({ env: SERVER_ENV.deck })
      .string()
      .min(1)
      .optional()
      .describe(`Presentation directory (defaults to bundled ${DEFAULT_SERVER_DECK})`),
    port: f
      .option({ env: SERVER_ENV.port })
      .number()
      .int()
      .min(0)
      .max(65535)
      .default(4321)
      .describe('Loopback HTTP port (0 chooses an available port)'),
    basePath: f
      .option({ env: SERVER_ENV.basePath })
      .string()
      .pipe(basePathSchema)
      .describe('Same-origin HTTP mount path, such as /api/slides/host')
      .optional(),
    fileStorageDir: f
      .option({ env: SERVER_ENV.fileStorageDir })
      .string()
      .min(1)
      .optional()
      .describe('Persistent per-user file storage directory; the deck is a read-only seed'),
    disableFileActions: f
      .option({ env: SERVER_ENV.disableFileActions })
      .boolean()
      .optional()
      .describe('Let the parent own file selection, naming and uploads; keep editing and exports'),
    headerStyle: f
      .option({ env: SERVER_ENV.headerStyle })
      .schema(HeaderContentInput.shape.headerStyle)
      .describe(
        'CSS to inject into the viewer and editor head; repeatable, accepts multiple values',
      ),
    headerStyleFile: f
      .option({ env: SERVER_ENV.headerStyleFile })
      .schema(HeaderContentInput.shape.headerStyleFile)
      .describe('UTF-8 CSS files to inline into the head; repeatable, accepts multiple paths'),
    headerScript: f
      .option({ env: SERVER_ENV.headerScript })
      .schema(HeaderContentInput.shape.headerScript)
      .describe(
        'JavaScript to inject into the viewer and editor head; repeatable, accepts multiple values',
      ),
    headerScriptFile: f
      .option({ env: SERVER_ENV.headerScriptFile })
      .schema(HeaderContentInput.shape.headerScriptFile)
      .describe(
        'UTF-8 JavaScript files to inline into the head; repeatable, accepts multiple paths',
      ),
    postgresConnectionUri: f
      .option({ env: SERVER_ENV.postgresConnectionUri })
      .string()
      .min(1)
      .optional()
      .describe('PostgreSQL connection URI instead of local file storage'),
    postgresSchema: f
      .option({ env: SERVER_ENV.postgresSchema })
      .string()
      .pipe(PostgresBlobSchemaName)
      .optional()
      .describe(
        `Dedicated PostgreSQL storage schema shared across app identities (default ${DEFAULT_POSTGRES_BLOB_SCHEMA})`,
      ),
    postgresConnectionEndpoint: f
      .option({ env: SERVER_ENV.postgresConnectionEndpoint })
      .string()
      .min(1)
      .optional()
      .describe('Connection endpoint called for each new PostgreSQL connection'),
    postgresConnectionBearerToken: f
      .option({ env: SERVER_ENV.postgresConnectionBearerToken })
      .string()
      .min(1)
      .optional()
      .describe('Parent-generated bearer token for the connection endpoint'),
    postgresConnectionBearerTokenFile: f
      .option({ env: SERVER_ENV.postgresConnectionBearerTokenFile })
      .string()
      .min(1)
      .optional()
      .describe('Alternative bearer token file, reread for each endpoint request'),
  })
  .superRefine((options, context) => {
    if (
      options.postgresConnectionUri !== undefined &&
      options.postgresConnectionEndpoint !== undefined
    ) {
      context.addIssue({
        code: 'custom',
        message:
          '--postgres-connection-uri and --postgres-connection-endpoint are mutually exclusive',
      });
    }
    if (
      options.postgresConnectionBearerToken !== undefined &&
      options.postgresConnectionBearerTokenFile !== undefined
    ) {
      context.addIssue({
        code: 'custom',
        message:
          '--postgres-connection-bearer-token and --postgres-connection-bearer-token-file are mutually exclusive',
      });
    }
    if (
      options.postgresConnectionEndpoint !== undefined &&
      options.postgresConnectionBearerToken === undefined &&
      options.postgresConnectionBearerTokenFile === undefined
    ) {
      context.addIssue({
        code: 'custom',
        message:
          '--postgres-connection-endpoint requires --postgres-connection-bearer-token or --postgres-connection-bearer-token-file (or their DBX_SLIDES_ environment variables)',
      });
    }
    if (
      options.postgresConnectionEndpoint === undefined &&
      (options.postgresConnectionBearerToken !== undefined ||
        options.postgresConnectionBearerTokenFile !== undefined)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'PostgreSQL connection token options require --postgres-connection-endpoint',
      });
    }
  });

export type SlidesOptions = z.input<typeof SlidesOptionsSchema>;
export type ServerCliOptions = z.output<typeof SlidesOptionsSchema>;
export const optionsJsonSchema = () =>
  z.toJSONSchema(SlidesOptionsSchema, { io: 'input', unrepresentable: 'any' });
