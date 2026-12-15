// IPC entry point used by @dbx-tools/slides. The native process owns all runtime-only imports.
import { loadSkills } from '@turboslide/mcp/skills';
import type { ServerCliOptions } from '@dbx-tools/slides/options';
import { ParentMessageSchema } from '@dbx-tools/slides/protocol';
import { launchServer } from './launch.ts';

let running: Awaited<ReturnType<typeof launchServer>>['server'] | undefined;
let closing: Promise<void> | undefined;
let activeOptions: ServerCliOptions | undefined;

async function close(): Promise<void> {
  closing ??= (async () => {
    if (running) {
      running.stop(true);
      await running.closeStorage();
      running = undefined;
    }
    if (process.connected) process.disconnect();
  })();
  await closing;
}

process.on('disconnect', () => void close());
process.once('SIGINT', () => void close());
process.once('SIGTERM', () => void close());
process.on('message', (message) => {
  void (async () => {
    const parsed = ParentMessageSchema.parse(message);
    if (parsed.type === 'close') {
      await close();
      return;
    }
    if (parsed.type === 'skills') {
      try {
        const registry = await loadSkills(activeOptions);
        const result =
          parsed.uri === undefined ? { skills: registry.list() } : await registry.read(parsed.uri);
        process.send?.({ type: 'skills', id: parsed.id, result });
      } catch {
        process.send?.({ type: 'skills-error', id: parsed.id });
      }
      return;
    }
    if (running) throw new Error('Slides server is already started');
    const options: ServerCliOptions = parsed.options;
    activeOptions = options;
    const { server } = await launchServer(options);
    running = server;
    if (closing) {
      running.stop(true);
      await running.closeStorage();
      running = undefined;
      return;
    }
    process.send?.({ type: 'ready', url: server.baseUrl });
  })().catch((error: unknown) => {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    process.send?.({
      type: 'error',
      ...(code === 'EADDRINUSE' || code === 'EACCES' ? { code } : {}),
      message: 'Slides server failed to initialize',
    });
    void close();
  });
});
