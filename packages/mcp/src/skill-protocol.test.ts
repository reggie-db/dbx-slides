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
  const uri = 'skill://dbx-slides-business-value/SKILL.md';
  const got = await connected.request({ method: 'skills/get', params: { uri } }, ResultSchema);
  expect(got.skill).toMatchObject({
    uri,
    frontmatter: { name: 'dbx-slides-business-value' },
    resources: expect.any(Array),
  });
  const directory = await connected.request(
    {
      method: 'resources/directory/read',
      params: { uri: 'skill://dbx-slides-business-value/references' },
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
  for (const name of [
    'dbx-slides-api',
    'dbx-slides-authoring',
    'dbx-slides-create',
    'dbx-slides-presentation-design',
    'dbx-slides-business-value',
    'dbx-slides-verify',
    'dbx-slides-bulk-edit',
    'dbx-slides-whole-deck',
  ]) {
    expect(JSON.stringify(listed)).toContain(name);
  }
  expect(JSON.stringify(listed)).not.toContain('turboslide-studio');
  for (const name of ['turboslide-studio', 'turboslide-api', 'business-value-slides']) {
    expect((await connected.callTool({ name: 'get_skill', arguments: { name } })).isError).toBe(
      true,
    );
  }
  await expect(
    connected.readResource({ uri: 'skill://turboslide-studio/SKILL.md' }),
  ).rejects.toThrow();
  const get = await connected.callTool({
    name: 'get_skill',
    arguments: { name: 'dbx-slides-business-value' },
  });
  expect(get.isError).not.toBe(true);
  expect(JSON.stringify(get)).toContain('references/catalog.json');
  const file = await connected.callTool({
    name: 'read_skill_file',
    arguments: { name: 'dbx-slides-business-value', path: 'references/catalog.json' },
  });
  expect(file.isError).not.toBe(true);
  const portableBrand = await connected.callTool({
    name: 'read_skill_file',
    arguments: {
      name: 'dbx-slides-business-value',
      path: 'references/portable-brand.md',
    },
  });
  expect(portableBrand.isError).not.toBe(true);
  expect(JSON.stringify(portableBrand)).toContain('brand.set');
  expect(JSON.stringify(portableBrand)).toContain('/colors/light/primary');
  const editorial = await connected.callTool({
    name: 'read_skill_file',
    arguments: { name: 'dbx-slides-business-value', path: 'references/editorial/index.json' },
  });
  expect(editorial.isError).not.toBe(true);
  for (const id of [
    'editorial-ranked-value',
    'editorial-route-comparison',
    'editorial-evidence-lanes',
    'editorial-delivery-timeline',
  ]) {
    expect(JSON.stringify(editorial)).toContain(id);
    for (const path of [`references/editorial/${id}.json`, `assets/slides/${id}.json`]) {
      const resource = await connected.callTool({
        name: 'read_skill_file',
        arguments: { name: 'dbx-slides-business-value', path },
      });
      expect(resource.isError).not.toBe(true);
      expect(JSON.stringify(resource)).toContain(id);
    }
  }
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
          arguments: { name: 'dbx-slides-business-value', path },
        })
      ).isError,
    ).toBe(true);
  }
  const resources = (await connected.listResources()).resources;
  expect(resources.some(({ uri }) => uri.startsWith('deck://'))).toBe(true);
  expect(resources.some(({ uri }) => uri === 'skill://index.json')).toBe(true);
  expect(
    (await connected.readResource({ uri: 'skill://dbx-slides-business-value/SKILL.md' })).contents,
  ).toHaveLength(1);
  expect(
    (await connected.callTool({ name: 'list_skills', arguments: { targetDeck: 'another' } }))
      .isError,
  ).toBe(true);
});
