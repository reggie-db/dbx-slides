// Optional read-only boundary experiment using the sibling dbx-tools installation.
// No server connects and no tool executes.
import { z } from 'zod';
import { MCPClient } from '../../../../dbx-tools/packages/js/node/appkit-mastra/node_modules/@mastra/mcp/dist/index.js';
import { standardSchemaToJSONSchema } from '../../../../dbx-tools/node_modules/@mastra/core/dist/schema/index.js';
import { NAMED_SCHEMAS } from '../../../packages/agent/src/generate/named.ts';
import { toolEntry } from '../../../packages/mcp/src/tools.ts';
import { ACTIONS } from '../../../packages/schema/src/actions.ts';

const spec = ACTIONS['slide.update'];
const original = toolEntry(spec).tool;
const originals = Object.values(NAMED_SCHEMAS).map((schema) => ({
  schema,
  metadata: z.globalRegistry.get(schema),
}));
let named: unknown;
try {
  for (const [id, schema] of Object.entries(NAMED_SCHEMAS))
    z.globalRegistry.add(schema, { ...z.globalRegistry.get(schema), id });
  named = z.toJSONSchema(spec.input, {
    target: 'draft-7',
    io: 'input',
    unrepresentable: 'any',
    reused: 'ref',
  });
} finally {
  for (const saved of originals) {
    z.globalRegistry.remove(saved.schema);
    if (saved.metadata !== undefined) z.globalRegistry.add(saved.schema, saved.metadata);
  }
}
const noInspector = z.toJSONSchema(spec.input, {
  target: 'draft-7',
  io: 'input',
  unrepresentable: 'any',
  reused: 'ref',
  override: ({ jsonSchema }) => {
    delete jsonSchema['x-inspector'];
  },
});
const valid = {
  slideId: 'research',
  baseRevision: 0,
  mutations: [
    {
      op: 'slide.replace',
      slideId: 'research',
      slide: { schemaVersion: 1, id: 'research', kind: 'statement', big: 'Example' },
    },
  ],
};
const cases = [
  ['valid', valid],
  ['extraRoot', { ...valid, unexpected: true }],
  [
    'invalidNested',
    {
      ...valid,
      mutations: [
        {
          op: 'slide.replace',
          slideId: 'research',
          slide: { schemaVersion: 1, id: 'research', kind: 'invalid-kind', big: 'Example' },
        },
      ],
    },
  ],
] as const;
const variants = [
  ['current', original.inputSchema],
  ['namedPreservingMetadata', named],
  ['withoutInspectorAnnotation', noInspector],
] as const;
const client = new MCPClient({
  id: 'schema-wire-research',
  servers: { slides: { url: new URL('http://127.0.0.1:1/mcp') } },
  registerProcessHooks: false,
});
const rows: unknown[] = [];
try {
  for (const [label, raw] of variants) {
    // Match an MCP wire boundary and remove Zod's non-enumerable ~standard property.
    const inputSchema = JSON.parse(JSON.stringify(raw)) as typeof original.inputSchema;
    const tool = await client.toolFromDefinition({
      serverName: 'slides',
      definition: { ...original, inputSchema, server: { name: 'slides' } },
    });
    const json = standardSchemaToJSONSchema(tool.inputSchema, { io: 'input' });
    const checks: { name: string; accepted: boolean }[] = [];
    for (const [name, input] of cases) {
      const result = await tool.inputSchema['~standard'].validate(input);
      checks.push({ name, accepted: !result.issues });
    }
    rows.push({
      label,
      vendor: tool.inputSchema['~standard'].vendor,
      bytes: Buffer.byteLength(JSON.stringify(json)),
      sameJson: JSON.stringify(json) === JSON.stringify(inputSchema),
      checks,
    });
  }
} finally {
  await client.disconnect();
}
console.log(JSON.stringify(rows, null, 2));
