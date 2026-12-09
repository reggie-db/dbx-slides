import { fileURLToPath } from 'node:url';

import { CommanderError } from 'commander';
import { f } from 'fireargs';
import { z } from 'zod';

import { SKILLS_ENV, SkillSourceInput } from '@turboslide/mcp/skills';

import { findDeckDir } from '@turboslide/cli/deck-files';
import {
  DEFAULT_POSTGRES_BLOB_SCHEMA,
  PostgresBlobSchemaName,
} from '@turboslide/store/blob-postgres';

import { startServer } from './server.ts';
import { HeaderContentInput } from './header-content.ts';
import { basePathSchema, DEFAULT_SERVER_DECK, serverPath, VIEWER_PATHS } from './shared.ts';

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

const ServerInput = z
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

export type ServerCliOptions = z.infer<typeof ServerInput>;

export function createServerCommand(
  handler: (options: ServerCliOptions) => void | Promise<void> = serve,
) {
  return f
    .command({
      name: 'dbx-slides-server',
      description: 'View presentations at / and edit them at /editor without Vite.',
      jsonOption: false,
      llmsOption: false,
      exitOverride: true,
      configureOutput: { writeErr: () => {} },
      addHelpText: {
        after: `
CLI values override environment variables. Explicit CLI connection and token sources
also override their environment alternatives. Specify only one source of each kind.
Without PostgreSQL options, presentations use local files.
Header content is trusted CSS/JavaScript, not HTML. Files are read once at startup.
Within each type, inline values precede files; all styles precede all scripts.
Endpoint requests use Authorization: Bearer <token>, including on loopback.
With PostgreSQL, ?user=<name> selects an isolated namespace.`,
      },
      preAction(command) {
        // Source selection is app policy; Commander owns flag and environment parsing.
        const sourceGroups = [
          ['postgresConnectionUri', 'postgresConnectionEndpoint'],
          ['postgresConnectionBearerToken', 'postgresConnectionBearerTokenFile'],
        ] as const satisfies ReadonlyArray<ReadonlyArray<keyof ServerCliOptions>>;
        for (const group of sourceGroups) {
          if (group.some((key) => command.getOptionValueSource(key) === 'cli')) {
            for (const key of group) {
              if (command.getOptionValueSource(key) === 'env') {
                command.setOptionValueWithSource(key, undefined, 'env');
              }
            }
          }
        }
        if (command.getOptionValue('postgresConnectionEndpoint') === undefined) {
          for (const key of sourceGroups[1]) {
            if (command.getOptionValueSource(key) === 'env') {
              command.setOptionValueWithSource(key, undefined, 'env');
            }
          }
        }
      },
    })
    .input(ServerInput)
    .output(z.void())
    .handler(async (options) => {
      await handler(options);
    });
}

export async function runServerCli(args: string[]): Promise<void> {
  try {
    await createServerCommand().parseAsync(args, { from: 'user' });
  } catch (error: unknown) {
    if (error instanceof CommanderError && error.exitCode === 0) return;
    throw error;
  }
}

async function serve(options: ServerCliOptions): Promise<void> {
  const {
    port,
    skillsCommit,
    skillsRepository,
    skillsCacheDir,
    basePath,
    fileStorageDir,
    disableFileActions,
    headerStyle,
    headerStyleFile,
    headerScript,
    headerScriptFile,
    postgresConnectionUri,
    postgresSchema,
    postgresConnectionEndpoint,
    postgresConnectionBearerToken,
    postgresConnectionBearerTokenFile,
  } = options;
  // The headless CLI retains TURBOSLIDE_DECK; server configuration uses only DBX_SLIDES_DECK.
  const directory = findDeckDir(
    process.cwd(),
    options.deck ?? fileURLToPath(new URL(`../../../${DEFAULT_SERVER_DECK}`, import.meta.url)),
    {},
  );
  const server = await startServer({
    directory,
    port,
    skillsCommit,
    skillsRepository,
    skillsCacheDir,
    disableFileActions,
    headerStyle,
    headerStyleFile,
    headerScript,
    headerScriptFile,
    ...(fileStorageDir === undefined ? {} : { fileStorageDir }),
    ...(basePath === undefined ? {} : { basePath }),
    ...(postgresConnectionUri === undefined ? {} : { postgresConnectionUri }),
    ...(postgresSchema === undefined ? {} : { postgresSchema }),
    ...(postgresConnectionEndpoint === undefined
      ? {}
      : {
          postgresConnectionEndpoint: {
            url: postgresConnectionEndpoint,
            ...(postgresConnectionBearerToken === undefined
              ? { bearerTokenFile: postgresConnectionBearerTokenFile! }
              : { bearerToken: postgresConnectionBearerToken }),
          },
        }),
  });
  console.log(
    `Server: ${server.baseUrl}\nDeck: ${directory}\nStorage: ${server.storage === 'postgres' ? 'PostgreSQL, scoped by ?user=' : 'files'}\nEditor: ${new URL(serverPath(VIEWER_PATHS.editor, basePath), server.url)}\nPress Ctrl+C to stop.`,
  );
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await server.stop(true);
    await server.closeStorage();
  };
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());
}
