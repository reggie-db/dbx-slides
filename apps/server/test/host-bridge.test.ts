import { expect, test } from 'bun:test';
import { createHostBridge, HOST_BRIDGE_CHANNEL, HOST_BRIDGE_VERSION } from '../src/host-bridge.ts';
import type { HostMessage, HostSaveState } from '../src/host-bridge.ts';

const scope = { instanceId: 'frame-1', basePath: '/slides/', deckId: 'first', user: 'person' };
const request = (id: string, method = 'prepare-navigation') => ({
  channel: HOST_BRIDGE_CHANNEL,
  version: HOST_BRIDGE_VERSION,
  scope,
  type: 'request',
  id,
  method,
});
const clean: HostSaveState = { ready: true, dirty: false, saving: false, error: null, revision: 2 };

test('publishes scoped state, ignores malformed or foreign scopes, and replies with an id', () => {
  const sent: HostMessage[] = [];
  const host = createHostBridge({
    scope,
    read: () => clean,
    flush: async () => {},
    send: (m) => sent.push(m),
  });
  host.publish('ready');
  expect(sent[0]).toMatchObject({ type: 'ready', scope, state: clean });
  for (const invalid of [
    null,
    { ...request('1'), scope: { ...scope, user: 'other' } },
    { ...request('1'), scope: { ...scope, instanceId: 'old' } },
    { ...request('1'), method: 'delete-all' },
    { ...request('1'), version: 99 },
    { ...request('1'), extra: true },
  ])
    host.receive(invalid);
  expect(sent).toHaveLength(1);
  host.receive(request('state', 'get-state'));
  expect(sent[1]).toMatchObject({ type: 'response', id: 'state', status: 'ok', state: clean });
});

test('deduplicates pending saves and cancels replies without cancelling writes', async () => {
  const finished = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const sent: HostMessage[] = [];
  let calls = 0;
  const host = createHostBridge({
    scope,
    read: () => clean,
    send: (m) => sent.push(m),
    flush: async () => {
      calls += 1;
      entered.resolve();
      await finished.promise;
    },
  });
  host.receive(request('save'));
  host.receive(request('save'));
  await entered.promise;
  expect(calls).toBe(1);
  expect(sent).toHaveLength(0);
  host.receive({ ...request('save'), type: 'cancel', method: undefined });
  expect(sent).toHaveLength(0); // Strict schema rejects extra fields.
  const { method: _method, ...cancel } = request('save');
  host.receive({ ...cancel, type: 'cancel' });
  expect(sent[0]).toMatchObject({ id: 'save', status: 'cancelled' });
  finished.resolve();
  await finished.promise;
  await Promise.resolve();
  expect(sent).toHaveLength(1);
  host.receive(request('save'));
  expect(sent[1]).toMatchObject({ id: 'save', status: 'cancelled' });
  host.dispose();
  host.receive(request('new', 'get-state'));
  expect(sent).toHaveLength(2);
});

test('navigation waits for save completion and blocks unsafe state or errors', async () => {
  for (const state of [
    clean,
    { ...clean, dirty: true },
    { ...clean, ready: false },
    { ...clean, error: 'save failed' },
  ]) {
    const reply = Promise.withResolvers<HostMessage>();
    const host = createHostBridge({
      scope,
      read: () => state,
      flush: async () => {},
      send: reply.resolve,
    });
    host.receive(request('save'));
    expect(await reply.promise).toMatchObject({
      id: 'save',
      status: state === clean ? 'ok' : 'blocked',
    });
  }
  const reply = Promise.withResolvers<HostMessage>();
  const host = createHostBridge({
    scope,
    read: () => clean,
    flush: async () => {
      throw new Error('save failed');
    },
    send: reply.resolve,
  });
  host.receive(request('save'));
  expect(await reply.promise).toMatchObject({ status: 'blocked' });
});
