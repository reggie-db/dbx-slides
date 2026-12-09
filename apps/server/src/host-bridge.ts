import { z } from 'zod';

export const HOST_BRIDGE_CHANNEL = 'dbx-slides';
export const HOST_BRIDGE_VERSION = 1;
const scopeSchema = z
  .object({
    instanceId: z.string().min(1),
    basePath: z.string(),
    deckId: z.string().min(1),
    user: z.string().min(1),
  })
  .strict();
export type HostScope = z.infer<typeof scopeSchema>;

const envelope = z.object({
  channel: z.literal(HOST_BRIDGE_CHANNEL),
  version: z.literal(HOST_BRIDGE_VERSION),
  scope: scopeSchema,
  id: z.string().min(1).max(128),
});
const requestSchema = z.discriminatedUnion('type', [
  envelope
    .extend({
      type: z.literal('request'),
      method: z.enum(['get-state', 'prepare-navigation']),
    })
    .strict(),
  envelope.extend({ type: z.literal('cancel') }).strict(),
]);
export type HostRequest = z.infer<typeof requestSchema>;
export type HostSaveState = {
  ready: boolean;
  dirty: boolean;
  saving: boolean;
  error: string | null;
  revision: number | null;
};
export type HostMessage = {
  channel: typeof HOST_BRIDGE_CHANNEL;
  version: typeof HOST_BRIDGE_VERSION;
  scope: HostScope;
} & (
  | { type: 'ready' | 'state'; state: HostSaveState }
  | {
      type: 'response';
      id: string;
      status: 'ok' | 'blocked' | 'cancelled' | 'busy';
      state: HostSaveState;
    }
);

/** One iframe instance. Cancellation abandons the reply, never an already-started save. */
export function createHostBridge(options: {
  scope: HostScope;
  read: () => HostSaveState;
  flush: () => Promise<void>;
  send: (message: HostMessage) => void;
}) {
  const { scope } = options;
  type Entry = { method: string; response?: HostMessage };
  const requests = new Map<string, Entry>();
  let disposed = false;
  const isInactive = (entry: Entry) => disposed || entry.response !== undefined;
  const send = (message: HostMessage) => {
    if (!disposed) options.send(message);
  };
  const base = { channel: HOST_BRIDGE_CHANNEL, version: HOST_BRIDGE_VERSION, scope } as const;
  const respond = (id: string, entry: Entry, status: 'ok' | 'blocked' | 'cancelled') => {
    entry.response = { ...base, type: 'response', id, status, state: options.read() };
    send(entry.response);
  };
  const publish = (type: 'ready' | 'state' = 'state') =>
    send({ ...base, type, state: options.read() });
  const receive = (value: unknown) => {
    if (disposed) return;
    const parsed = requestSchema.safeParse(value);
    if (!parsed.success) return;
    const request = parsed.data;
    if (
      request.scope.instanceId !== scope.instanceId ||
      request.scope.basePath !== scope.basePath ||
      request.scope.deckId !== scope.deckId ||
      request.scope.user !== scope.user
    )
      return;
    const existing = requests.get(request.id);
    if (request.type === 'cancel') {
      if (existing && !existing.response) respond(request.id, existing, 'cancelled');
      return;
    }
    if (existing) {
      if (existing.method === request.method && existing.response) send(existing.response);
      return;
    }
    if (requests.size >= 64) {
      const completed = [...requests].find(([, entry]) => entry.response !== undefined);
      if (completed) requests.delete(completed[0]);
      else {
        send({ ...base, type: 'response', id: request.id, status: 'busy', state: options.read() });
        return;
      }
    }
    const entry: Entry = { method: request.method };
    requests.set(request.id, entry);
    if (request.method === 'get-state') {
      respond(request.id, entry, 'ok');
      return;
    }
    void (async () => {
      let failed = false;
      try {
        await options.flush();
      } catch {
        failed = true;
      }
      if (isInactive(entry)) return;
      const state = options.read();
      respond(
        request.id,
        entry,
        failed || !state.ready || state.dirty || state.saving || state.error ? 'blocked' : 'ok',
      );
    })();
  };
  return {
    publish,
    receive,
    dispose: () => {
      disposed = true;
      requests.clear();
    },
  };
}
