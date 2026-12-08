import { runServerCli } from './cli.ts';

try {
  await runServerCli(process.argv.slice(2));
} catch (error: unknown) {
  console.error('server:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
