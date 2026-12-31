import { beforeAll, expect, it } from 'vitest';
import {
  Body,
  Controller,
  Post,
  Query,
  type DynamicModule,
  type Type,
} from '@nestjs/common';
import {
  MODULE_METADATA,
  PATH_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { z } from 'zod';
import { AppModule } from '../app.module';

type ModuleImport = NonNullable<DynamicModule['imports']>[number];

/** Controllers of several domains, so that a walk that misses modules cannot pass. */
const knownPaths = [
  'apk-uploads',
  'backups/files',
  'container-workspaces',
  'devices',
  'egress-gateways',
  'features',
  'platform/docker/hosts',
  'remote-desktops',
  'scheduled-tasks',
  'settings',
  'virtual-machines',
  'workflow-webhooks',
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

const pathOf = (target: object) =>
  Reflect.getMetadata(PATH_METADATA, target) as string | undefined;

it('reaches the controllers of every domain', () => {
  expect(controllers.map(pathOf)).toEqual(expect.arrayContaining(knownPaths));
});

it('keeps browser backup transfers out of the shared-secret API', () => {
  const paths = controllers.flatMap((controller) => {
    const { prototype } = controller as {
      prototype: Record<string, object>;
    };
    return Object.getOwnPropertyNames(prototype).map(
      (method) => `${pathOf(controller)}/${pathOf(prototype[method]) ?? ''}`,
    );
  });
  expect(paths.filter((path) => path.includes('transfer'))).toEqual([]);
});

/** The methods that take a whole body or query which no schema checks. */
const unvalidated = (controller: Type) => {
  const { prototype } = controller as { prototype: object };
  return Object.getOwnPropertyNames(prototype).filter((method) => {
    const parameters = (Reflect.getMetadata(
      ROUTE_ARGS_METADATA,
      controller,
      method,
    ) ?? {}) as Record<string, { data?: unknown; schema?: unknown }>;
    return Object.entries(parameters).some(
      ([key, { data, schema }]) =>
        [RouteParamtypes.BODY, RouteParamtypes.QUERY].includes(
          Number(key.split(':')[0]),
        ) &&
        data === undefined &&
        !schema,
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
};

it('validates every body and query that a handler does not check itself', () => {
  expect(
    Object.fromEntries(
      controllers
        .map((controller) => [controller.name, unvalidated(controller)])
        .filter(([, methods]) => methods.length > 0),
    ),
  ).toEqual(checkedInTheHandler);
});

it('notices a body or query that nothing validates', () => {
  class ProbeDto {}
  type Caller = { userId: string };
  const schema = z.strictObject({ userId: z.string() });
  @Controller()
  class ProbeController {
    @Post() typeOnlyBody(@Body() _body: Caller) {}
    @Post() typeOnlyQuery(@Query() _query: Caller) {}
    @Post() listBody(@Body() _body: ProbeDto[]) {}
    @Post() classBody(@Body() _body: ProbeDto) {}
    @Post() ownPipe(@Body({ transform: String }) _body: Caller) {}
    @Post() withSchema(@Body({ schema }) _body: Caller) {}
    @Post() oneField(@Query('name') _name: string) {}
  }

  expect(unvalidated(ProbeController)).toEqual([
    'typeOnlyBody',
    'typeOnlyQuery',
    'listBody',
    'classBody',
    'ownPipe',
  ]);
});
