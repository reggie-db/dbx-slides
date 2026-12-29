import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { generateGrammar } from './grammar.ts';
import { fieldType, toJsonSchema, typeLabel } from './json-schema.ts';

// A field's type in the reference names each member of a union (the post-deploy review: the
// fields slide, layout and mutations read "object | object | object"), and an array of a union
// keeps the union inside its brackets.

const label = (schema: z.ZodType): string => typeLabel(toJsonSchema(schema));

describe('a type label', () => {
  it('names the members of a discriminated union by their value of the discriminator', () => {
    const layout = z.discriminatedUnion('type', [
      z.object({ type: z.literal('cols'), ratio: z.number() }),
      z.object({ type: z.literal('center') }),
    ]);
    expect(label(layout)).toBe('{ type: "cols" | "center" }');
    expect(label(z.array(layout))).toBe('{ type: "cols" | "center" }[]');
    expect(label(layout.nullable())).toBe('{ type: "cols" | "center" } | null');
  });

  it('names other object members by their title, else their required keys', () => {
    expect(
      label(z.union([z.object({ principalId: z.string() }), z.object({ email: z.string() })])),
    ).toBe('{ principalId } | { email }');
    expect(
      label(
        z.union([
          z.object({ a: z.string() }).meta({ title: 'By id' }),
          z.object({ b: z.string() }).meta({ title: 'By email' }),
        ]),
      ),
    ).toBe('By id | By email');
    expect(label(z.union([z.string(), z.object({ slide: z.string() })]))).toBe(
      'string | { slide }',
    );
  });

  it('keeps an array of values in parentheses', () => {
    expect(label(z.array(z.enum(['read', 'write'])))).toBe('("read" | "write")[]');
    expect(label(z.array(z.string()))).toBe('string[]');
  });
});

describe('a field type', () => {
  const type = (schema: z.ZodType, names?: ReadonlyMap<string, string>): string =>
    fieldType(toJsonSchema(schema), {}, names);

  it('spells out nested objects, optional fields and arrays', () => {
    const series = z.array(z.object({ name: z.string(), values: z.array(z.number()).optional() }));
    expect(type(series)).toBe('{ name: string; values?: number[] }[]');
    expect(type(z.array(z.union([z.string(), z.object({ slide: z.string() })])))).toBe(
      '(string | { slide: string })[]',
    );
  });

  it('uses the given name for a repeated label', () => {
    const color = z.enum(['ink', 'paper']);
    const names = new Map([[type(color), 'Color']]);
    expect(type(z.object({ fill: color.optional() }), names)).toBe('{ fill?: Color }');
  });
});

describe('the grammar reference', () => {
  it('states the shape of every nested block field', () => {
    const grammar = generateGrammar();
    expect(grammar).toContain('`series: { name: string; values: number[]; color?: Color }[]`');
    expect(grammar).toContain('- `pos?: { x: number; y: number; w: number; h: number;');
    // An agent carries this text for a whole run, so growth here costs every step.
    expect(grammar.length).toBeLessThan(100_000);
  });
});
