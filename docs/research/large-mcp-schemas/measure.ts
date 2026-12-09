// Read-only measurements of the existing owners and a native Zod metadata option.
// Run from the repository root: bun docs/research/large-mcp-schemas/measure.ts
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { NAMED_SCHEMAS } from '../../../packages/agent/src/generate/named.ts';
import {
  compactOutputSchema,
  deriveTools,
  outputSchemaFor,
} from '../../../packages/mcp/src/tools.ts';

const bytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value));
const prettyBytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value, null, 2));
function namedInputOf(schema: z.ZodType): unknown {
  const originals = Object.values(NAMED_SCHEMAS).map((named) => ({
    schema: named,
    metadata: z.globalRegistry.get(named),
  }));
  try {
    // Preserve descriptions and all other metadata. An empty registry loses them.
    for (const [id, named] of Object.entries(NAMED_SCHEMAS))
      z.globalRegistry.add(named, { ...z.globalRegistry.get(named), id });
    return z.toJSONSchema(schema, {
      target: 'draft-7',
      io: 'input',
      unrepresentable: 'any',
      reused: 'ref',
    });
  } finally {
    for (const original of originals) {
      z.globalRegistry.remove(original.schema);
      if (original.metadata !== undefined) z.globalRegistry.add(original.schema, original.metadata);
    }
  }
}

function localRefs(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(localRefs);
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) =>
    key === '$ref' && typeof child === 'string' && child.startsWith('#/')
      ? [child]
      : localRefs(child),
  );
}

function resolves(root: unknown, ref: string): boolean {
  let node: unknown = root;
  for (const key of ref.slice(2).split('/')) {
    if (node === null || typeof node !== 'object') return false;
    node = Reflect.get(node, key.replaceAll('~1', '/').replaceAll('~0', '~'));
  }
  return node !== undefined;
}

const entries = deriveTools(() => true);
const rows = entries.map(({ tool, spec }) => {
  const options = { target: 'draft-7', unrepresentable: 'any' } as const;
  const inlineInput = z.toJSONSchema(spec.input, { ...options, io: 'input' });
  const namedInput = namedInputOf(spec.input);
  const noInspectorInput = z.toJSONSchema(spec.input, {
    ...options,
    io: 'input',
    reused: 'ref',
    override: ({ jsonSchema }) => {
      delete jsonSchema['x-inspector'];
    },
  });
  const refOutput = z.toJSONSchema(spec.output, {
    ...options,
    io: 'output',
    reused: 'ref',
  });
  const fullOutput = outputSchemaFor(spec);
  const refs = localRefs(namedInput);
  return {
    name: tool.name,
    input: bytes(tool.inputSchema),
    inlineInput: bytes(inlineInput),
    namedInput: bytes(namedInput),
    noInspectorInput: bytes(noInspectorInput),
    inputRefCount: localRefs(tool.inputSchema).length,
    namedInputUnresolvedRefs: refs.filter((ref) => !resolves(namedInput, ref)),
    servedOutput: bytes(tool.outputSchema),
    fullOutput: bytes(fullOutput),
    refOutputUnwrapped: bytes(refOutput),
    refOutputAfterExistingCompactorUnwrapped: bytes(compactOutputSchema(refOutput)),
    tool: bytes(tool),
    prettyInput: prettyBytes(tool.inputSchema),
    prettyFullOutput: prettyBytes(fullOutput),
  };
});

const generated: { $defs: Record<string, unknown>; tools: unknown[] } = JSON.parse(
  readFileSync(
    new URL('../../../packages/agent/generated/mcp-tools.json', import.meta.url),
    'utf8',
  ),
);
const sum = (
  field:
    'input' | 'inlineInput' | 'namedInput' | 'noInspectorInput' | 'servedOutput' | 'fullOutput',
) => rows.reduce((total, row) => total + row[field], 0);

console.log(
  JSON.stringify(
    {
      scope: 'All schema-owned MCP tools, before the runtime implemented-handler filter',
      encoding: 'Compact JSON UTF-8 bytes unless a field starts with pretty',
      tools: rows.length,
      totals: {
        input: sum('input'),
        inlineInput: sum('inlineInput'),
        namedInput: sum('namedInput'),
        noInspectorInput: sum('noInspectorInput'),
        servedOutput: sum('servedOutput'),
        fullOutput: sum('fullOutput'),
        toolsListResult: bytes({ tools: entries.map((entry) => entry.tool) }),
        sumOfToolObjects: rows.reduce((total, row) => total + row.tool, 0),
      },
      countsAboveOneMillionBytes: {
        input: rows.filter((row) => row.input > 1_000_000).length,
        tool: rows.filter((row) => row.tool > 1_000_000).length,
        prettyInput: rows.filter((row) => row.prettyInput > 1_000_000).length,
        prettyFullOutput: rows.filter((row) => row.prettyFullOutput > 1_000_000).length,
      },
      generatedContract: {
        compact: bytes(generated),
        prettyFile: readFileSync(
          new URL('../../../packages/agent/generated/mcp-tools.json', import.meta.url),
        ).length,
        definitions: Object.keys(generated.$defs).length,
        definitionsBytes: bytes(generated.$defs),
      },
      rows: rows.toSorted((left, right) => right.tool - left.tool),
    },
    null,
    2,
  ),
);
