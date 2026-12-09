#!/usr/bin/env bun
import { runCli } from './cli.ts';

try {
  await runCli(process.argv.slice(2));
} catch {
  console.error('dbx-slides: startup failed; check the runtime cache, network and options');
  process.exitCode = 1;
}
