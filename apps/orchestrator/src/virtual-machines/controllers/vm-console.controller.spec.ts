import { Logger, RequestMethod, ValidationPipe } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import { LIBVIRT_CONSOLE } from '../../libvirt/contracts/libvirt-console.port';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import { InMemoryLibvirt } from '../../libvirt/testing/in-memory-libvirt';
import { seedHosts } from '../../libvirt/testing/inventory-seed';
import { VmConsoleService } from '../console/vm-console.service';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { userContext } from '../lifecycle/machine-actions';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import {
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import { VmConsoleController } from './vm-console.controller';

const [seedA, seedB] = seedHosts(['a', 'b']);

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };
const alice = { 'x-rebroid-vm-user': 'alice', 'x-rebroid-vm-scope': 'owner' };
const bob = { 'x-rebroid-vm-user': 'bob', 'x-rebroid-vm-scope': 'owner' };

type Ref = { hostId: string; uuid: string };

const base = (ref: Ref) =>
  `/virtual-machines/hosts/${ref.hostId}/machines/${ref.uuid}/console`;

describe('virtual machine console routes', () => {
  let server: NestFastifyApplication;
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let featureEnabled: boolean;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    featureEnabled = true;
    const fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    world = await openLifecycleWorld(fake);
    const module = await Test.createTestingModule({
      controllers: [VmConsoleController],
      providers: [
        VmConsoleService,
        { provide: LIBVIRT_CONSOLE, useValue: fake.consolePort },
        { provide: InventoryReadModel, useValue: world.model },
        { provide: VirtualMachineLifecycleService, useValue: world.lifecycle },
        {
          provide: FeatureFlagsService,
          useValue: {
            assertEnabled: () => {
              if (!featureEnabled) {
                throw new FeatureDisabledException('feature.virtual-machines');
              }
            },
          },
        },
      ],
    }).compile();
    server = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    server.useGlobalGuards(
      new FeatureFlagsGuard(new Reflector(), module.get(FeatureFlagsService)),
    );
    server.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await server.close();
    await world.close();
  });

  const get = (ref: Ref, headers: Record<string, string> = admin) =>
    server.inject({ method: 'GET', url: base(ref), headers });

  const setUp = (ref: Ref, headers: Record<string, string> = admin) =>
    server.inject({ method: 'POST', url: `${base(ref)}/setup`, headers });

  describe('GET console', () => {
    it('reports what the machine needs, without the socket path or the password', async () => {
      world.fake.configureConsole('a', machines.db.uuid, {
        vnc: 'socket',
        password: 'hunter2-secret',
        tablet: true,
      });
      world.fake.configureConsole('a', machines.web.uuid, { vnc: 'tcp' });

      const ready = await get(machines.db);
      const needsSetup = await get(machines.web);

      expect(ready.statusCode).toBe(200);
      expect(ready.json()).toEqual({
        vnc: { state: 'ready', reason: null, hasPassword: true },
        pointer: 'tablet',
        clipboard: { state: 'unavailable', reason: 'no-channel' },
      });
      expect(ready.body).not.toContain('hunter2-secret');
      expect(ready.body).not.toContain('.sock');
      expect(needsSetup.json().vnc).toEqual({
        state: 'setup-required',
        reason: 'tcp-listen',
        hasPassword: null,
      });
    });

    it('reports a running machine with the socket path without returning it', async () => {
      world.fake.configureConsole('a', machines.web.uuid, { vnc: 'socket' });
      await world.fake.lifecyclePort.forceOff(machines.web);
      await world.fake.lifecyclePort.start(machines.web);

      const response = await get(machines.web);

      expect(response.json().vnc.state).toBe('ready');
      expect(response.body).not.toContain('vnc.sock');
    });

    it('answers for the owner and for an administrator, and 404 for anyone else', async () => {
      expect((await get(machines.db, alice)).statusCode).toBe(200);
      expect((await get(machines.db, admin)).statusCode).toBe(200);
      expect((await get(machines.db, bob)).statusCode).toBe(404);
      expect((await get(machines.ci, alice)).statusCode).toBe(404);
    });

    it('answers 404 for an unknown machine and a malformed UUID', async () => {
      const unknown = {
        hostId: 'a',
        uuid: '00000000-0000-4000-8000-00000000dead',
      };
      expect((await get(unknown)).statusCode).toBe(404);
      expect((await get({ hostId: 'a', uuid: 'nope' })).statusCode).toBe(404);
    });

    it('answers 503 while the host is down', async () => {
      world.fake.drop('a');
      const response = await get(machines.db);
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ code: 'host_unavailable' });
    });
  });

  describe('POST console/setup', () => {
    it('sets up a shut off machine for its next start, and says so only once', async () => {
      const first = await setUp(machines.db, alice);
      const info = await get(machines.db);
      const second = await setUp(machines.db, alice);

      expect(first.statusCode).toBe(200);
      expect(first.json()).toEqual({ appliesAt: 'next-start' });
      expect(info.json().vnc.state).toBe('ready');
      expect(info.json().pointer).toBe('tablet');
      expect(second.json()).toEqual({ appliesAt: 'already' });
    });

    it('leaves a running machine to restart, never restarting it', async () => {
      const run = (await world.fake.consolePort.getConsoleInfo(machines.web))
        .domainId;

      const response = await setUp(machines.web);
      const info = await get(machines.web);

      expect(response.json()).toEqual({ appliesAt: 'next-start' });
      expect(info.json().vnc).toEqual({
        state: 'restart-required',
        reason: null,
        hasPassword: null,
      });
      expect(
        (await world.fake.consolePort.getConsoleInfo(machines.web)).domainId,
      ).toBe(run);
      expect(world.fake.callCount('forceOff')).toBe(0);
      expect(world.fake.callCount('shutdown')).toBe(0);

      await world.fake.lifecyclePort.forceOff(machines.web);
      await world.fake.lifecyclePort.start(machines.web);
      expect((await get(machines.web)).json().vnc.state).toBe('ready');
    });

    it('is open to the owner and to all, and 404 for another owner', async () => {
      expect((await setUp(machines.db, bob)).statusCode).toBe(404);
      expect((await setUp(machines.ci, alice)).statusCode).toBe(404);
      expect((await setUp(machines.db, alice)).statusCode).toBe(200);
      expect((await setUp(machines.ci, admin)).statusCode).toBe(200);
      expect((await setUp(machines.archive, bob)).statusCode).toBe(200);
      expect(world.fake.callCount('setUpConsole')).toBe(3);
    });

    it('answers 409 restore_in_progress during a restore, without touching libvirt', async () => {
      await world.admission.close();

      const response = await setUp(machines.db);

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ code: 'restore_in_progress' });
      expect(world.fake.callCount('setUpConsole')).toBe(0);
      // Reading the console is not a change.
      expect((await get(machines.db)).statusCode).toBe(200);
    });

    it('answers 422 for a transient machine and leaves it as it is', async () => {
      world.fake.undefineRunningMachine('a', machines.web.uuid);

      const response = await setUp(machines.web);

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({ code: 'unsupported' });
    });

    it.each([
      ['ConnectionLost', 503],
      ['Timeout', 503],
      ['Failed', 502],
    ] as const)('maps the adapter’s %s to %i', async (kind, status) => {
      world.fake.failNext('setUpConsole', new LibvirtAdapterError(kind));
      expect((await setUp(machines.db)).statusCode).toBe(status);
    });

    it('runs behind the machine’s other changes, one at a time', async () => {
      const release = world.fake.hold('setUpConsole');
      const setup = setUp(machines.db);
      await world.flush();
      const start = world.lifecycle.perform(
        userContext({ userId: 'admin', scope: 'all' }),
        machines.db,
        'start',
      );
      await world.flush();
      expect(world.fake.callCount('setUpConsole')).toBe(1);
      expect(world.fake.callCount('start')).toBe(0);

      release();
      expect((await setup).statusCode).toBe(200);
      expect((await start).machine.state).toBe('running');
      expect(world.fake.callCount('start')).toBe(1);
    });
  });

  describe('feature guard', () => {
    const routes = () =>
      Object.getOwnPropertyNames(VmConsoleController.prototype).flatMap(
        (name) => {
          const handler = (
            VmConsoleController.prototype as unknown as Record<string, unknown>
          )[name];
          if (typeof handler !== 'function') return [];
          const path = Reflect.getMetadata(PATH_METADATA, handler) as
            string | undefined;
          const method = Reflect.getMetadata(METHOD_METADATA, handler) as
            RequestMethod | undefined;
          if (path === undefined || method === undefined) return [];
          const root = Reflect.getMetadata(
            PATH_METADATA,
            VmConsoleController,
          ) as string;
          return [
            {
              method: RequestMethod[method],
              url: `/${root}${path === '/' ? '' : `/${path}`}`
                .replace(':hostId', 'a')
                .replace(':uuid', machines.db.uuid),
            },
          ];
        },
      );

    it('covers the info route and the setup route', () => {
      expect(
        routes()
          .map(({ method, url }) => `${method} ${url}`)
          .sort(),
      ).toEqual([
        `GET /virtual-machines/hosts/a/machines/${machines.db.uuid}/console`,
        `POST /virtual-machines/hosts/a/machines/${machines.db.uuid}/console/setup`,
      ]);
    });

    it('refuses both while the feature is off, without touching libvirt', async () => {
      featureEnabled = false;

      for (const { method, url } of routes()) {
        const response = await server.inject({
          method: method as 'GET' | 'POST',
          url,
          headers: admin,
        });
        expect([method, url, response.statusCode]).toEqual([method, url, 409]);
        expect(response.json()).toMatchObject({ code: 'feature_disabled' });
      }
      expect(world.fake.callCount('getConsoleInfo')).toBe(0);
      expect(world.fake.callCount('setUpConsole')).toBe(0);
    });
  });
});
