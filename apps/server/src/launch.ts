// Shared native startup adapter for the CLI and IPC child.
import { fileURLToPath } from 'node:url';
import { DEFAULT_SERVER_DECK } from '@dbx-tools/slides/options';
import type { ServerCliOptions } from '@dbx-tools/slides/options';
import { findDeckDir } from '@turboslide/cli/deck-files';
import { startServer } from './server.ts';

export async function launchServer(options: ServerCliOptions) {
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
  return { server, directory };
}
