import { describe, it, expect } from 'vitest';
import type { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { HttpValidationPipe } from './http-validation.pipe';

const pipe = new HttpValidationPipe();
const schema = z.strictObject({
  name: z.string().trim().min(1),
  pins: z.array(z.strictObject({ cpu: z.int() })).optional(),
});
const transform = (value: unknown) =>
  pipe.transform(value, { type: 'body', schema }) as Promise<unknown>;
const refusal = async (value: unknown) => {
  const error = await transform(value).catch((caught: unknown) => caught);
  return (error as BadRequestException).getResponse() as {
    message: string[];
    fields: string[];
  };
};

describe('HttpValidationPipe with a schema', () => {
  it('answers with what the schema made of the value', async () => {
    await expect(transform({ name: ' a ' })).resolves.toEqual({ name: 'a' });
  });

  it.each([
    ['a refused field', { name: '' }, ['name']],
    ['an unknown key', { name: 'a', more: 1 }, ['more']],
    ['a nested unknown key', { name: 'a', pins: [{ cpu: 1, x: 1 }] }, ['pins']],
    ['one field refused twice', { name: 'a', pins: [{}, {}] }, ['pins']],
    ['no value', undefined, ['name']],
    ['null', null, ['name']],
    ['a value that is no object', [], ['body']],
  ])('names the fields of %s', async (_, value, fields) => {
    expect((await refusal(value)).fields).toEqual(fields);
  });

  it('says where a value was refused, up to a limit', async () => {
    const { message } = await refusal({
      name: 'a',
      pins: Array.from({ length: 50_000 }, () => ({ cpu: '' })),
    });
    expect(message[0]).toMatch(/^pins\.0\.cpu: ./);
    expect(message.join('').length).toBeLessThan(11_000);
  });
});

it.each([
  ['a repeated value', ['a', 'b'], 'a,b'],
  ['a value', 'a', 'a'],
  ['no value', undefined, undefined],
])('passes %s of the query on as text', async (_, value, expected) => {
  await expect(
    pipe.transform<unknown>(value, {
      type: 'query',
      data: 'ownerUserId',
      metatype: String,
    }),
  ).resolves.toEqual(expected);
});
