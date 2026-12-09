import { f } from 'fireargs';
import { z } from 'zod';
import { SlidesOptionsSchema, type ServerCliOptions } from './options.ts';

export function createServerCommand(handler: (options: ServerCliOptions) => void | Promise<void>) {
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
    .input(SlidesOptionsSchema)
    .output(z.void())
    .handler(async (options) => {
      await handler(options);
    });
}
