import { parseArgs } from './args.ts';
import type { Author, CommandContext } from './context.ts';
import type { Output } from './output.ts';

export type SlideIds = 'all' | string[];

export type ActionCommandEnv = {
  cwd: string;
  processEnv: NodeJS.ProcessEnv;
  author: Author;
  log: (line: string) => void;
};

type Command = (ctx: CommandContext) => Promise<number>;

/** Runs a CLI command with its JSON result captured and its human lines sent to the caller's log. */
export async function runActionCommand(
  env: ActionCommandEnv,
  command: Command,
  argv: string[],
): Promise<{ code: number; result: unknown }> {
  let result: unknown;
  const args = parseArgs(argv);
  const out: Output = {
    json: true,
    human: env.log,
    warn: env.log,
    result: (value) => {
      result = value;
    },
  };
  const code = await command({
    args,
    out,
    cwd: env.cwd,
    env: env.processEnv,
    author: env.author,
    rest: args.positionals,
    readStdin: async () => '',
  });
  return { code, result };
}

export function slideIdsArgv(slideIds: SlideIds): string[] {
  return slideIds === 'all' ? ['all'] : [...slideIds];
}
