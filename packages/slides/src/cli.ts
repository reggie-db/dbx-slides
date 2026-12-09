import { CommanderError } from 'commander';
import { createServerCommand } from './command.ts';
import { start } from './slides.ts';

export async function runCli(args: string[]): Promise<void> {
  try {
    await createServerCommand(async (options) => {
      const server = await start({ options, handleSignals: true });
      console.log(`Server: ${server.url}\nEditor: ${server.editorUrl}`);
    }).parseAsync(args, { from: 'user' });
  } catch (error: unknown) {
    if (error instanceof CommanderError && error.exitCode === 0) return;
    throw error;
  }
}
