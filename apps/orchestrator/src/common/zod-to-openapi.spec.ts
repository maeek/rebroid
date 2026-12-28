import {
  ApiExtraModels,
  DocumentBuilder,
  SwaggerModule,
} from '@nestjs/swagger';
import { Controller, Get } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { z } from 'zod';
import { zodToOpenApi } from '@rebroid/core/contracts/openapi';
import { extraModelsOf } from './zod-to-openapi';

const convert = (schema: unknown) => zodToOpenApi(schema);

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

it('adds a schema that no route has to the document', async () => {
  const part = z.object({ a: z.string() }).meta({ id: 'SpecEventPartDto' });
  const event = z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('one'), part }),
      z.object({ kind: z.literal('none') }),
    ])
    .meta({ id: 'SpecEventDto' });
  @ApiExtraModels(...extraModelsOf(event))
  @Controller()
  class SpecController {
    @Get() read() {}
  }
  const module = await Test.createTestingModule({
    controllers: [SpecController],
  }).compile();
  const document = SwaggerModule.createDocument(
    module.createNestApplication(new FastifyAdapter()),
    new DocumentBuilder().build(),
  );
  expect(JSON.parse(JSON.stringify(document.components?.schemas))).toEqual({
    SpecEventPartDto: {
      type: 'object',
      properties: { a: { type: 'string' } },
      required: ['a'],
    },
    SpecEventDto: {
      oneOf: [
        {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['one'] },
            part: { $ref: '#/components/schemas/SpecEventPartDto' },
          },
          required: ['kind', 'part'],
        },
        {
          type: 'object',
          properties: { kind: { type: 'string', enum: ['none'] } },
          required: ['kind'],
        },
      ],
    },
  });
});
