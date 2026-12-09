import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { createDispatcher } from '@turboslide/agent/dispatch';
import { afterEach, expect, it } from 'vitest';
import { createMcpServer } from './server.ts';
import { SKILLS_EXTENSION, SKILL_TOOLS } from './skill-protocol.ts';

const closes: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of closes.splice(0)) await close();
});
async function client() {
  const dispatcher = createDispatcher();
  const created = createMcpServer({
    dispatcher,
    author: { kind: 'agent', name: 'skills-test' },
    source: {
      deckId: 'test',
      manifest: async () => ({}),
      slides: async () => [],
      slide: async () => undefined,
      latestRender: async () => undefined,
      latestSheet: async () => undefined,
    },
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await created.server.connect(b);
  const connected = new Client({ name: 'test', version: '0' });
  await connected.connect(a);
  closes.push(async () => {
    await connected.close();
    await created.server.close();
  });
  return connected;
}

it('advertises the extension and serves Beta entries and directories over the SDK extension point', async () => {
  const connected = await client();
  expect(connected.getServerCapabilities()?.extensions?.[SKILLS_EXTENSION]).toEqual({
    directoryRead: true,
  });
  const listed = await connected.request({ method: 'skills/list', params: {} }, ResultSchema);
  expect(listed).toMatchObject({
    resultType: 'complete',
    ttlMs: 0,
    cacheScope: 'public',
    skills: expect.any(Array),
  });
  const uri = 'skill://business-value-slides/SKILL.md';
  const got = await connected.request({ method: 'skills/get', params: { uri } }, ResultSchema);
  expect(got.skill).toMatchObject({
    uri,
    frontmatter: { name: 'business-value-slides' },
    resources: expect.any(Array),
  });
  const directory = await connected.request(
    {
      method: 'resources/directory/read',
      params: { uri: 'skill://business-value-slides/references' },
    },
    ResultSchema,
  );
  expect(directory.resources).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'catalog.json' })]),
  );
  await expect(
    connected.request(
      { method: 'skills/get', params: { uri: 'skill://missing/SKILL.md' } },
      ResultSchema,
    ),
  ).rejects.toMatchObject({ code: -32602 });
  await expect(
    connected.request({ method: 'skills/list', params: { cursor: 'invalid' } }, ResultSchema),
  ).rejects.toMatchObject({ code: -32602 });
});

it('composes skill resources with deck resources and offers progressive read-only tool fallbacks', async () => {
  const connected = await client();
  const tools = (await connected.listTools()).tools;
  expect(tools.map(({ name }) => name)).toEqual(SKILL_TOOLS.map(({ name }) => name));
  for (const tool of tools) {
    expect(tool.annotations?.readOnlyHint).toBe(true);
    expect(tool._meta?.['turboslide.dev/approval-scope']).toBeUndefined();
    expect(tool.inputSchema.properties).not.toHaveProperty('targetDeck');
  }
  const listed = await connected.callTool({ name: 'list_skills', arguments: {} });
  expect(JSON.stringify(listed)).not.toContain('sha256:');
  const get = await connected.callTool({
    name: 'get_skill',
    arguments: { name: 'business-value-slides' },
  });
  expect(get.isError).not.toBe(true);
  expect(JSON.stringify(get)).toContain('references/catalog.json');
  const file = await connected.callTool({
    name: 'read_skill_file',
    arguments: { name: 'business-value-slides', path: 'references/catalog.json' },
  });
  expect(file.isError).not.toBe(true);
  for (const path of [
    '../SKILL.md',
    '/etc/passwd',
    'references/../../SKILL.md',
    '%2e%2e/SKILL.md',
    'missing.json',
  ]) {
    expect(
      (
        await connected.callTool({
          name: 'read_skill_file',
          arguments: { name: 'business-value-slides', path },
        })
      ).isError,
    ).toBe(true);
  }
  const resources = (await connected.listResources()).resources;
  expect(resources.some(({ uri }) => uri.startsWith('deck://'))).toBe(true);
  expect(resources.some(({ uri }) => uri === 'skill://index.json')).toBe(true);
  expect(
    (await connected.readResource({ uri: 'skill://business-value-slides/SKILL.md' })).contents,
  ).toHaveLength(1);
  expect(
    (await connected.callTool({ name: 'list_skills', arguments: { targetDeck: 'another' } }))
      .isError,
  ).toBe(true);
});
