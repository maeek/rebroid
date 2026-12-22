import { z } from 'zod';
import { zodToOpenApi } from './zod-to-openapi';

const convert = (schema: unknown) =>
  zodToOpenApi(schema, { schemaType: 'input' });

describe('zodToOpenApi', () => {
  it('describes what is sent, with only the limits a schema sets itself', () => {
    const schema = z.strictObject({
      count: z.int(),
      from: z.int().min(1),
      name: z.string().trim().max(5).nullish(),
    });
    expect(convert(schema)?.schema).toEqual({
      type: 'object',
      properties: {
        count: { type: 'integer' },
        from: { type: 'integer', minimum: 1 },
        name: { type: 'string', maxLength: 5, nullable: true },
      },
      required: ['count', 'from'],
      additionalProperties: false,
    });
  });

  it('makes a component of every schema with an id', () => {
    const part = z.strictObject({ a: z.string() }).meta({ id: 'SpecPartDto' });
    expect(convert(z.strictObject({ part }))).toMatchObject({
      schema: {
        properties: { part: { $ref: expect.stringMatching(/SpecPartDto$/) } },
      },
      components: { SpecPartDto: { type: 'object' } },
    });
  });

  it('leaves other schemas to Nest', () => {
    expect(convert({ '~standard': {} })).toBeUndefined();
  });
});
