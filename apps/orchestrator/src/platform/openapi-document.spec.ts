import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  Body,
  Controller,
  Post,
  Query,
  type DynamicModule,
  type Type,
} from '@nestjs/common';
import { MODULE_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { buildOpenApiDocument } from './openapi-document';

type OpenApiDocument = ReturnType<typeof buildOpenApiDocument>;
type ModuleImport = NonNullable<DynamicModule['imports']>[number];

const contractPath = resolve(
  __dirname,
  '../../../../packages/orchestrator-contracts/openapi.json',
);

/** `scripts/openapi-generate.mjs --fetch` sets it to write the document instead of comparing it. */
const writes = process.env.REBROID_WRITE_OPENAPI === '1';

/** One path of each domain, so that a walk that misses modules cannot pass. */
const knownPaths = [
  '/api/v1/apk-uploads/library',
  '/api/v1/automations/commands',
  '/api/v1/backups/files',
  '/api/v1/backups/jobs',
  '/api/v1/backups/restore/preflights',
  '/api/v1/container-workspaces',
  '/api/v1/devices',
  '/api/v1/devices/external/availability',
  '/api/v1/devices/{id}/lifecycle/recreate',
  '/api/v1/devices/{id}/runtime/snapshot',
  '/api/v1/devices/{id}/viewer/session',
  '/api/v1/egress-gateways',
  '/api/v1/events/token',
  '/api/v1/features',
  '/api/v1/metrics',
  '/api/v1/network-policies/reconcile',
  '/api/v1/platform/container-images/pulls',
  '/api/v1/platform/display-sidecar/health',
  '/api/v1/platform/docker/hosts',
  '/api/v1/platform/docker/operation-limits',
  '/api/v1/platform/docker/workflow-containers',
  '/api/v1/platform/logging',
  '/api/v1/platform/logging/entries',
  '/api/v1/platform/security-audit',
  '/api/v1/platform/system-resources/capacity',
  '/api/v1/remote-desktops',
  '/api/v1/scheduled-tasks/preview',
  '/api/v1/settings',
  '/api/v1/virtual-machines/hosts',
  '/api/v1/workflow-webhooks',
  '/health/live',
];

/** The controllers of a module and of everything it imports, in the order in which Nest scans them. */
const controllersOf = async (root: ModuleImport) => {
  const seen = new Set<unknown>();
  const found = new Set<Type>();
  const visit = async (entry: ModuleImport): Promise<void> => {
    const imported = await entry;
    if (seen.has(imported)) return;
    seen.add(imported);
    if ('forwardRef' in imported)
      return visit(imported.forwardRef() as ModuleImport);

    // A dynamic module adds to what its class declares.
    const {
      module,
      controllers = [],
      imports = [],
    }: DynamicModule = 'module' in imported ? imported : { module: imported };
    const declared = <T>(key: string) =>
      (Reflect.getMetadata(key, module) ?? []) as T[];
    for (const controller of [
      ...declared<Type>(MODULE_METADATA.CONTROLLERS),
      ...controllers,
    ])
      found.add(controller);
    for (const next of [
      ...declared<ModuleImport>(MODULE_METADATA.IMPORTS),
      ...imports,
    ])
      await visit(next);
  };
  await visit(root);
  return [...found];
};

let controllers: Type[];

beforeAll(async () => {
  controllers = await controllersOf(AppModule);
});

const generate = async () => {
  const module = await Test.createTestingModule({ controllers })
    .useMocker(() => ({}))
    .compile();
  const app = module.createNestApplication(new FastifyAdapter());
  try {
    app.setGlobalPrefix('api/v1', {
      exclude: ['health/live', 'health/ready'],
    });
    // As a client reads it, without undefined values.
    return JSON.parse(
      JSON.stringify(buildOpenApiDocument(app)),
    ) as OpenApiDocument;
  } finally {
    await app.close();
  }
};

/** Compares two maps entry by entry, so that a failure shows one path or schema. */
const expectSameEntries = (
  actual: Record<string, unknown> = {},
  expected: Record<string, unknown> = {},
) => {
  expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort());
  for (const [name, value] of Object.entries(expected))
    expect({ [name]: actual[name] }).toEqual({ [name]: value });
};

it('matches the committed OpenAPI contract', async () => {
  const { paths, components, ...rest } = await generate();
  expect(Object.keys(paths)).toEqual(expect.arrayContaining(knownPaths));

  if (writes) {
    const document = { ...rest, paths, components };
    writeFileSync(contractPath, `${JSON.stringify(document, null, 2)}\n`);
    return;
  }

  const committed = JSON.parse(
    readFileSync(contractPath, 'utf8'),
  ) as OpenApiDocument;
  expectSameEntries(committed.paths, paths);
  expectSameEntries(committed.components?.schemas, components?.schemas);
  expect({
    ...committed,
    paths: undefined,
    components: { ...committed.components, schemas: undefined },
  }).toEqual({
    ...rest,
    components: { ...components, schemas: undefined },
  });
}, 60_000);

/** What a parameter without a class has at runtime. Nest validates none of them. */
const typesNothingValidates = new Set<unknown>([
  undefined,
  Object,
  Array,
  String,
  Number,
  Boolean,
]);

/** The methods that take a whole body or query which no schema or DTO class checks. */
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
      { index: number; data?: unknown; schema?: unknown }
    >;
    return Object.entries(parameters).some(
      ([key, { index, data, schema }]) =>
        [RouteParamtypes.BODY, RouteParamtypes.QUERY].includes(
          Number(key.split(':')[0]),
        ) &&
        data === undefined &&
        !schema &&
        typesNothingValidates.has(types[index]),
    );
  });
};

/** Methods that check the body themselves. */
const checkedInTheHandler: Record<string, string[]> = {
  // Who may ask is decided before the body is read, and each refusal has its own sentence.
  ExternalAndroidDevicesController: [
    'pairWireless',
    'checkTcp',
    'updateTcpPolicy',
    'updateTrustPolicy',
    'forgetRemembered',
    'register',
    'connect',
    'verify',
    'remember',
    'setUnattendedConnect',
  ],
  ExternalDeviceViewerController: ['open'],
  ExternalViewerAdministrationController: ['revoke'],
  // `deliver` takes whatever the sender of a webhook posts.
  WorkflowWebhooksController: [
    'create',
    'rename',
    'updateSettings',
    'enable',
    'addListener',
    'updateListener',
    'deliver',
  ],
};

(writes ? it.skip : it)(
  'validates every body and query that a handler does not check itself',
  () => {
    expect(
      Object.fromEntries(
        controllers
          .map((controller) => [controller.name, unvalidated(controller)])
          .filter(([, methods]) => methods.length > 0),
      ),
    ).toEqual(checkedInTheHandler);
  },
);

it('notices a body or query that nothing validates', () => {
  class ProbeDto {}
  type Caller = { userId: string };
  @Controller()
  class ProbeController {
    @Post() typeOnlyBody(@Body() _body: Caller) {}
    @Post() typeOnlyQuery(@Query() _query: Caller) {}
    @Post() listBody(@Body() _body: ProbeDto[]) {}
    @Post() classBody(@Body() _body: ProbeDto) {}
    @Post() ownPipe(@Body({ transform: String }) _body: Caller) {}
    @Post() oneField(@Query('name') _name: string) {}
  }

  expect(unvalidated(ProbeController)).toEqual([
    'typeOnlyBody',
    'typeOnlyQuery',
    'listBody',
    'ownPipe',
  ]);
});
