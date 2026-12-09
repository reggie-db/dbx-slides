import { CommanderError } from 'commander';
import { createServerCommand } from '@dbx-tools/slides/command';
import { SERVER_ENV, VIEWER_PATHS } from '@dbx-tools/slides/options';
import type { ServerCliOptions } from '@dbx-tools/slides/options';
import { launchServer } from './launch.ts';
import { serverPath } from './shared.ts';

export { createServerCommand, SERVER_ENV };
export type { ServerCliOptions };

export async function runServerCli(args: string[]): Promise<void> {
  try {
    await createServerCommand(serve).parseAsync(args, { from: 'user' });
  } catch (error) {
    if (error instanceof CommanderError && error.exitCode === 0) return;
    throw error;
  }
}

async function serve(options: ServerCliOptions): Promise<void> {
  const { server, directory } = await launchServer(options);
  const { basePath } = options;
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
