import { Logger, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { runtimeQuotaHeaders } from '@rebroid/core/machines/runtime-quota';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { machinePowerActions } from '../lifecycle/machine-actions';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import {
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import { MachineActionsController } from './machine-actions.controller';
import { requestValidation } from '../testing/request-validation';

const [seedA, seedB] = seedHosts(['a', 'b']);

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };
const alice = { 'x-rebroid-vm-user': 'alice' };
const bob = { 'x-rebroid-vm-user': 'bob', 'x-rebroid-vm-scope': 'owner' };
const quota = (limit: string) => ({
  ...alice,
  [runtimeQuotaHeaders.maxOpenApps]: limit,
});

const base = (ref: { hostId: string; uuid: string }) =>
  `/virtual-machines/hosts/${ref.hostId}/machines/${ref.uuid}`;

describe('virtual machine action routes', () => {
  let server: NestFastifyApplication;
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let featureEnabled: boolean;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    featureEnabled = true;
    world = await openLifecycleWorld(
      new InMemoryLibvirt([
        { id: 'a', seed: seedA },
        { id: 'b', seed: seedB },
      ]),
    );
    const module = await Test.createTestingModule({
      controllers: [MachineActionsController],
      providers: [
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
    server.useGlobalPipes(requestValidation());
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await server.close();
    await world.close();
  });

  const post = (
    ref: { hostId: string; uuid: string },
    action: string,
    headers: Record<string, string> = admin,
  ) =>
    server.inject({
      method: 'POST',
      url: `${base(ref)}/actions/${action}`,
      headers,
    });

  const putAutostart = (
    ref: { hostId: string; uuid: string },
    payload: unknown,
    headers: Record<string, string> = admin,
  ) =>
    server.inject({
      method: 'PUT',
      url: `${base(ref)}/autostart`,
      headers,
      payload: payload as object,
    });

  describe('actions', () => {
    it('starts a machine and returns it with its host’s freshness', async () => {
      const response = await post(machines.db, 'start');

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        host: { hostId: 'a', state: 'connected', available: true },
        machine: {
          hostId: 'a',
          uuid: machines.db.uuid,
          name: 'a-db',
          state: 'running',
          ownerUserId: 'alice',
          tags: [],
          note: '',
        },
      });
    });

    it.each(machinePowerActions.filter((action) => action !== 'start'))(
      'answers %s with the machine read again',
      async (action) => {
        if (action === 'resume') await post(machines.web, 'pause');

        const response = await post(machines.web, action);

        expect(response.statusCode).toBe(200);
        expect(response.json().machine.uuid).toBe(machines.web.uuid);
      },
    );

    it('sets autostart', async () => {
      const response = await putAutostart(machines.db, { enabled: true });

      expect(response.statusCode).toBe(200);
      expect(response.json().machine).toMatchObject({
        uuid: machines.db.uuid,
        autostart: true,
      });
    });

    it('lets an owner act on their own machine', async () => {
      const response = await post(machines.web, 'pause', alice);

      expect(response.statusCode).toBe(200);
    });
  });

  describe('errors', () => {
    it('answers a machine outside the caller’s scope, and one that does not exist, with 404', async () => {
      const foreign = await post(machines.web, 'force-off', bob);
      const missing = await post(
        { hostId: 'a', uuid: '00000000-0000-4000-8000-00000000dead' },
        'start',
      );
      const autostart = await putAutostart(
        machines.web,
        { enabled: true },
        bob,
      );

      expect(foreign.statusCode).toBe(404);
      expect(foreign.json()).toMatchObject({ code: 'not_found' });
      expect(missing.statusCode).toBe(404);
      expect(autostart.statusCode).toBe(404);
      await expect(
        world.model.getMachine({ userId: 'admin', scope: 'all' }, machines.web),
      ).resolves.toMatchObject({ machine: { state: 'running' } });
    });

    it('answers an action the state does not allow with 409', async () => {
      const response = await post(machines.web, 'start');

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ code: 'invalid_state' });
    });

    it('answers an unknown action with 404 and a missing user with 400', async () => {
      expect((await post(machines.db, 'explode')).statusCode).toBe(404);
      expect((await post(machines.db, 'start', {})).statusCode).toBe(400);
    });

    it('answers a start past the open-machine limit with 409 open_machine_quota_exceeded', async () => {
      const response = await server.inject({
        method: 'POST',
        url: `${base(machines.db)}/actions/start`,
        headers: quota('1'),
      });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        code: 'open_machine_quota_exceeded',
      });
      expect(world.fake.callCount('start')).toBe(0);
    });

    it('starts within the limit and refuses a limit that is not a number', async () => {
      const within = await server.inject({
        method: 'POST',
        url: `${base(machines.db)}/actions/start`,
        headers: quota('2'),
      });
      const invalid = await server.inject({
        method: 'POST',
        url: `${base(machines.db)}/actions/start`,
        headers: quota('lots'),
      });

      expect(within.statusCode).toBe(200);
      expect(invalid.statusCode).toBe(400);
    });

    it('answers 409 restore_in_progress while a restore runs', async () => {
      await world.admission.close();

      const response = await post(machines.web, 'reboot');

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ code: 'restore_in_progress' });
    });

    it.each([
      ['ConnectionLost', 503, 'connection_lost'],
      ['Timeout', 503, 'timeout'],
      ['Unsupported', 422, 'unsupported'],
      ['Denied', 502, 'denied'],
      ['Failed', 502, 'failed'],
    ] as const)('maps the adapter’s %s to %i', async (kind, status, code) => {
      world.fake.failNext('reboot', new LibvirtAdapterError(kind));

      const response = await post(machines.web, 'reboot');

      expect(response.statusCode).toBe(status);
      expect(response.json()).toMatchObject({ code });
      // The action may have run, so nothing says it can be sent again.
      expect(response.json()).not.toHaveProperty('retryable');
    });

    it('answers 503 host_busy, to be sent again, for an action that never ran', async () => {
      world.fake.failNext(
        'reboot',
        new LibvirtAdapterError('Timeout', undefined, 'host_busy'),
      );

      const response = await post(machines.web, 'reboot');

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        code: 'host_busy',
        retryable: true,
      });
    });

    it('does not ask to send an action again that ran, when only the read after it was busy', async () => {
      world.fake.failNext(
        'getMachine',
        new LibvirtAdapterError('Timeout', undefined, 'host_busy'),
      );

      const response = await post(machines.web, 'reboot');

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ code: 'timeout' });
      expect(response.json()).not.toHaveProperty('retryable');
      expect(world.fake.callCount('reboot')).toBe(1);
    });

    it('answers 503 host_unavailable while the host is down', async () => {
      world.fake.drop('a');

      const response = await post(machines.web, 'reboot');

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        code: 'host_unavailable',
        retryable: true,
      });
    });

    it('refuses an autostart body that is not a boolean', async () => {
      expect(
        (await putAutostart(machines.db, { enabled: 'yes' })).statusCode,
      ).toBe(400);
      expect((await putAutostart(machines.db, {})).statusCode).toBe(400);
    });
  });

  describe('feature guard', () => {
    const routes = () => {
      const controller = MachineActionsController;
      const root = Reflect.getMetadata(PATH_METADATA, controller) as string;
      return Object.getOwnPropertyNames(controller.prototype).flatMap(
        (name) => {
          const handler = (
            controller.prototype as unknown as Record<string, unknown>
          )[name];
          if (typeof handler !== 'function') return [];
          const path = Reflect.getMetadata(PATH_METADATA, handler) as
            string | undefined;
          const method = Reflect.getMetadata(METHOD_METADATA, handler) as
            RequestMethod | undefined;
          if (path === undefined || method === undefined) return [];
          return [
            {
              method: RequestMethod[method],
              url: `/${root}/${path}`
                .replace(':hostId', 'a')
                .replace(':uuid', machines.db.uuid)
                .replace(':action', 'start'),
            },
          ];
        },
      );
    };

    it('covers the action route and the autostart route', () => {
      expect(
        routes()
          .map(({ method, url }) => `${method} ${url}`)
          .sort(),
      ).toEqual([
        `POST /virtual-machines/hosts/a/machines/${machines.db.uuid}/actions/start`,
        `PUT /virtual-machines/hosts/a/machines/${machines.db.uuid}/autostart`,
      ]);
    });

    it('refuses both while the feature is off, without touching libvirt', async () => {
      featureEnabled = false;

      for (const { method, url } of routes()) {
        const response = await server.inject({
          method: method as 'POST',
          url,
          headers: admin,
          payload: url.endsWith('/autostart') ? { enabled: true } : undefined,
        });
        expect([method, url, response.statusCode]).toEqual([method, url, 409]);
        expect(response.json()).toMatchObject({ code: 'feature_disabled' });
      }
      expect(world.fake.callCount('start')).toBe(0);
      expect(world.fake.callCount('setAutostart')).toBe(0);
    });
  });
});
