import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { z } from 'zod';
import {
  ChildMessageSchema,
  RuntimeReleaseSchema,
  SkillReadSchema,
  SkillsResultSchema,
} from './protocol.ts';
import {
  EMBEDDED_RUNTIME_ENV,
  RELEASE_SKILLS_ENV,
  SERVER_ENV,
  SlidesOptionsSchema,
  VIEWER_PATHS,
} from './options.ts';
import type { SlidesOptions, ServerCliOptions } from './options.ts';
import type { InitOptions, Installation } from './install.ts';
import pinned from '../runtime.json';

/**
 * The server entrypoint of the source checkout this module runs from, such as a package linked
 * for development. A published package runs compiled output and never matches.
 */
function checkoutEntrypoint(): string | undefined {
  if (!import.meta.url.endsWith('/packages/slides/src/slides.ts')) return undefined;
  const entrypoint = fileURLToPath(new URL('../../../apps/server/src/child.ts', import.meta.url));
  return existsSync(entrypoint) ? entrypoint : undefined;
}

/**
 * Checking, downloading and preparation begin only when this function is called. A source
 * checkout runs its own server source instead, unless the caller names a release.
 */
export async function init(options: InitOptions = {}): Promise<Installation> {
  const entrypoint = options.release ? undefined : checkoutEntrypoint();
  if (entrypoint) {
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    return { root, entrypoint, release: RuntimeReleaseSchema.parse(pinned) };
  }
  const { installRuntime } = await import('./install.ts');
  return installRuntime(options, RuntimeReleaseSchema.parse(pinned));
}

export type StartOptions = InitOptions & {
  options?: SlidesOptions;
  cwd?: string;
  startupTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  /** CLI lifecycle only; embedding hosts should call close or pass their lifecycle signal. */
  handleSignals?: boolean;
};
export type SlidesServer = {
  readonly url: URL;
  readonly editorUrl: URL;
  readonly mcpUrl: URL;
  readonly mcpPath: string;
  readonly pid: number;
  readonly installation: Installation;
  readonly options: ServerCliOptions;
  readonly closed: Promise<void>;
  skills(): Promise<z.infer<typeof SkillsResultSchema>>;
  readSkill(uri: string): Promise<z.infer<typeof SkillReadSchema>>;
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
};

/** Launch one owned child, await native MCP readiness, and return a closeable handle. */
export async function start(config: StartOptions = {}): Promise<SlidesServer> {
  // Cold commit-pinned skill retrieval uses the skills library's five-minute clone budget.
  const startupTimeoutMs = config.startupTimeoutMs ?? 5 * 60_000;
  const options = SlidesOptionsSchema.parse(config.options ?? {});
  if (
    !options.postgresConnectionUri &&
    !options.postgresConnectionEndpoint &&
    !options.fileStorageDir
  )
    options.fileStorageDir = join(resolve(config.cwd ?? process.cwd()), '.dbx-slides');
  const installation = await init(config);
  config.signal?.throwIfAborted();
  const env = { ...process.env };
  // The CLI has already parsed its environment through the canonical schema.
  for (const key of Object.values(SERVER_ENV)) delete env[key];
  for (const key of Object.values(EMBEDDED_RUNTIME_ENV)) delete env[key];
  delete env[RELEASE_SKILLS_ENV];
  // No secrets, header code or schema-owned settings go through process arguments.
  const child = spawn(process.execPath, [installation.entrypoint], {
    cwd: resolve(config.cwd ?? process.cwd()),
    env,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  let ended = false;
  let closePromise: Promise<void> | undefined;
  let sequence = 0;
  const requests = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  const closed = new Promise<void>((done) => {
    child.once('exit', () => {
      ended = true;
      done();
    });
    child.once('error', () => {
      ended = true;
      done();
    });
  });
  const onSignal = () => {
    void close();
  };
  const cleanup = () => {
    config.signal?.removeEventListener('abort', onSignal);
    if (config.handleSignals) {
      process.removeListener('SIGINT', onSignal);
      process.removeListener('SIGTERM', onSignal);
    }
    for (const request of requests.values()) request.reject(new Error('Slides server closed'));
    requests.clear();
  };
  void closed.then(cleanup);
  const close = (): Promise<void> =>
    (closePromise ??= (async () => {
      cleanup();
      if (ended) return;
      const timer = setTimeout(() => child.kill('SIGKILL'), config.shutdownTimeoutMs ?? 5_000);
      timer.unref();
      try {
        if (child.connected) child.send({ type: 'close' }, () => {});
        else child.kill('SIGTERM');
        await closed;
      } finally {
        clearTimeout(timer);
      }
    })());
  config.signal?.addEventListener('abort', onSignal, { once: true });
  if (config.handleSignals) {
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);
  }
  child.on('message', (message) => {
    const result = ChildMessageSchema.safeParse(message);
    if (!result.success) return;
    const value = result.data;
    if (value.type !== 'skills' && value.type !== 'skills-error') return;
    const pending = requests.get(value.id);
    requests.delete(value.id);
    if (value.type === 'skills') pending?.resolve(value.result);
    else pending?.reject(new Error('Skill resource is unavailable'));
  });
  try {
    const url = await new Promise<URL>((done, fail) => {
      const timer = setTimeout(() => fail(new Error('Slides startup timed out')), startupTimeoutMs);
      const finish = (error?: Error, url?: URL) => {
        clearTimeout(timer);
        child.removeListener('message', onMessage);
        child.removeListener('error', onError);
        if (error) fail(error);
        else done(url!);
      };
      const onError = () => finish(new Error('Slides process could not start'));
      const onMessage = (message: unknown) => {
        const parsed = ChildMessageSchema.safeParse(message);
        if (!parsed.success) return;
        if (parsed.data.type === 'ready') {
          const url = new URL(parsed.data.url);
          if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
            finish(new Error('Slides child returned an invalid loopback address'));
            return;
          }
          void fetch(new URL(`${url.pathname.replace(/\/+$/, '')}${VIEWER_PATHS.health}`, url), {
            signal: AbortSignal.any([
              AbortSignal.timeout(startupTimeoutMs),
              ...(config.signal ? [config.signal] : []),
            ]),
          })
            .then(async (response) => {
              await response.body?.cancel();
              if (!response.ok) throw new Error('MCP discovery is not ready');
              finish(undefined, url);
            })
            .catch(() => finish(new Error('Slides MCP readiness failed')));
        }
        if (parsed.data.type === 'error') {
          finish(
            new Error(
              parsed.data.code === 'EADDRINUSE'
                ? `Slides port ${options.port} is already in use`
                : 'Slides server failed to initialize',
            ),
          );
        }
      };
      child.on('message', onMessage);
      child.once('error', onError);
      void closed.then(() => finish(new Error('Slides process exited before readiness')));
      child.once('spawn', () =>
        child.send({ type: 'start', options }, (error) => {
          if (error) finish(new Error('Cannot configure slides server'));
        }),
      );
    });
    config.signal?.throwIfAborted();
    const request = (uri?: string) =>
      new Promise<unknown>((done, fail) => {
        if (ended || closePromise) {
          fail(new Error('Slides server closed'));
          return;
        }
        const id = ++sequence;
        requests.set(id, { resolve: done, reject: fail });
        child.send({ type: 'skills', id, uri }, (error) => {
          if (error) {
            requests.delete(id);
            fail(new Error('Slides server disconnected'));
          }
        });
      });
    const path = (part: string) => `${url.pathname.replace(/\/+$/, '')}${part}`;
    return {
      url,
      editorUrl: new URL(path(VIEWER_PATHS.editor), url),
      mcpUrl: new URL(path(VIEWER_PATHS.mcp), url),
      mcpPath: path(VIEWER_PATHS.mcp),
      pid: child.pid!,
      installation,
      options,
      closed,
      close,
      skills: async () => SkillsResultSchema.parse(await request()),
      readSkill: async (uri) => SkillReadSchema.parse(await request(uri)),
      [Symbol.asyncDispose]: close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
