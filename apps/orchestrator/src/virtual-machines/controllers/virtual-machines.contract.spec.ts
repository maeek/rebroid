import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Body, Controller, Post, Query, type Type } from '@nestjs/common';
import { MODULE_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { BrowserEventsController } from '../../browser-events/browser-events.controller';
import { zodToOpenApi } from '../../common/zod-to-openapi';
import { AssignMachineOwnerDto } from '../dto/machine-metadata.dto';
import type { Caller } from '../scope/caller';
import { VirtualMachinesModule } from '../virtual-machines.module';

const contractPath = resolve(
  __dirname,
  '../../../../../packages/orchestrator-contracts/openapi.json',
);

const controllers: Type[] = [
  ...(Reflect.getMetadata(
    MODULE_METADATA.CONTROLLERS,
    VirtualMachinesModule,
  ) as Type[]),
  BrowserEventsController,
];

it('matches the committed OpenAPI contract for virtual machines', async () => {
  const module = await Test.createTestingModule({ controllers })
    .useMocker(() => ({}))
    .compile();
  const app = module.createNestApplication(new FastifyAdapter());
  try {
    app.setGlobalPrefix('api/v1');
    const generated = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
      { standardSchemaConverter: zodToOpenApi },
    );
    const committed = JSON.parse(
      readFileSync(contractPath, 'utf8'),
    ) as typeof generated;
    const paths = Object.keys(generated.paths);
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.sort()).toEqual(
      Object.keys(committed.paths)
        .filter((path) => /^\/api\/v1\/(virtual-machines|events)\//.test(path))
        .sort(),
    );
    for (const path of paths)
      expect(committed.paths[path]).toEqual(generated.paths[path]);
    for (const [name, schema] of Object.entries(
      generated.components?.schemas ?? {},
    ))
      expect({ [name]: committed.components?.schemas?.[name] }).toEqual({
        [name]: schema,
      });
  } finally {
    await app.close();
  }
});

/** What a parameter without a class has at runtime. Nest validates none of them. */
const typesNothingValidates = new Set<unknown>([
  undefined,
  Object,
  Array,
  String,
  Number,
  Boolean,
]);

/** The methods that take a whole body or query which no schema, DTO class or pipe of its own checks. */
const unvalidated = (controller: Type) => {
  const { prototype } = controller as { prototype: object };
  return Object.getOwnPropertyNames(prototype).filter((method) => {
    const types = (Reflect.getMetadata(
      'design:paramtypes',
      prototype,
      method,
    ) ?? []) as unknown[];
    const parameters = (Reflect.getMetadata(
      ROUTE_ARGS_METADATA,
      controller,
      method,
    ) ?? {}) as Record<
      string,
      { index: number; data?: unknown; pipes?: unknown[]; schema?: unknown }
    >;
    return Object.entries(parameters).some(
      ([key, { index, data, pipes, schema }]) =>
        [RouteParamtypes.BODY, RouteParamtypes.QUERY].includes(
          Number(key.split(':')[0]),
        ) &&
        data === undefined &&
        !schema &&
        !pipes?.length &&
        typesNothingValidates.has(types[index]),
    );
  });
};

it('validates every body and query', () => {
  for (const controller of controllers)
    expect({ [controller.name]: unvalidated(controller) }).toEqual({
      [controller.name]: [],
    });
});

it('notices a body or query that nothing validates', () => {
  @Controller()
  class ProbeController {
    @Post() typeOnlyBody(@Body() _body: Caller) {}
    @Post() typeOnlyQuery(@Query() _query: Caller) {}
    @Post() listBody(@Body() _body: AssignMachineOwnerDto[]) {}
    @Post() classBody(@Body() _body: AssignMachineOwnerDto) {}
    @Post() ownPipe(@Body({ transform: String }) _body: Caller) {}
    @Post() oneField(@Query('name') _name: string) {}
  }

  expect(unvalidated(ProbeController)).toEqual([
    'typeOnlyBody',
    'typeOnlyQuery',
    'listBody',
  ]);
});
