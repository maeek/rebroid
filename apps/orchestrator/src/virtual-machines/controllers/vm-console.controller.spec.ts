import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { Logger, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { keyboardLayouts } from '@rebroid/core/virtual-machines/limits';
import { keyboardLayoutIds } from '@rebroid/rfb/keyboard';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import {
  LIBVIRT_CONSOLE,
  LibvirtAdapterError,
} from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { ConsoleAutomationState } from '../console/automation/console-automation-state';
import { VmConsoleService } from '../console/vm-console.service';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import { MachineMetadataStore } from '../metadata/machine-metadata.store';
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
    server = await serveControllers({
      controllers: [VmConsoleController],
      providers: [
        VmConsoleService,
        ConsoleAutomationState,
        { provide: LIBVIRT_CONSOLE, useValue: fake.consolePort },
        { provide: InventoryReadModel, useValue: world.model },
        { provide: MachineMetadataService, useValue: world.metadata },
        { provide: VirtualMachineLifecycleService, useValue: world.lifecycle },
      ],
      features: {
        assertEnabled: () => {
          if (!featureEnabled) {
            throw new FeatureDisabledException('feature.virtual-machines');
          }
        },
      },
    });
  });

  afterEach(async () => {
    await server.close();
    await world.close();
  });

  const get = (ref: Ref, headers: Record<string, string> = admin) =>
    server.inject({ method: 'GET', url: base(ref), headers });

  const setUp = (ref: Ref, headers: Record<string, string> = admin) =>
    server.inject({ method: 'POST', url: `${base(ref)}/setup`, headers });

  const putSettings = (
    ref: Ref,
    payload: unknown,
    headers: Record<string, string> = admin,
  ) =>
    server.inject({
      method: 'PUT',
      url: `${base(ref)}/settings`,
      headers,
      payload: payload as object,
    });

  /** The stored layout of a machine, read from the table. */
  const storedLayout = async (ref: Ref) => {
    const rows = await world.database.db.query<
      { keyboardLayout: string | null }[]
    >(
      'SELECT keyboardLayout FROM virtual_machine_metadata WHERE hostId = ? AND uuid = ?',
      [ref.hostId, ref.uuid],
    );
    return rows[0]?.keyboardLayout;
  };

  describe('GET console/screenshot', () => {
    const screenshot = (ref: Ref, headers: Record<string, string> = admin) =>
      server.inject({
        method: 'GET',
        url: `${base(ref)}/screenshot`,
        headers,
      });

    it('answers with a picture of a running machine', async () => {
      const response = await screenshot(machines.web);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        webpBase64: expect.stringMatching(/^UklGR/),
        width: 64,
        height: 40,
      });
    });

    it('takes one picture for all who ask soon after each other', async () => {
      const [first, second] = await Promise.all([
        screenshot(machines.web),
        screenshot(machines.web, alice),
      ]);
      const third = await screenshot(machines.web);
      expect(second.json()).toEqual(first.json());
      expect(third.json()).toEqual(first.json());
      expect(world.fake.callCount('screenshot')).toBe(1);
    });

    it('does not show the screen of a machine outside the scope, also when there is a picture of it', async () => {
      expect((await screenshot(machines.ci, alice)).statusCode).toBe(404);
      expect(world.fake.callCount('screenshot')).toBe(0);
      expect((await screenshot(machines.web)).statusCode).toBe(200);
      expect((await screenshot(machines.web, bob)).statusCode).toBe(404);
    });

    it('does not show the last picture of a machine that has stopped since', async () => {
      expect((await screenshot(machines.web)).statusCode).toBe(200);
      await world.fake.lifecyclePort.forceOff(machines.web);
      await world.model.readFresh(machines.web);
      expect((await screenshot(machines.web)).statusCode).toBe(409);
    });

    it('answers 409 for a machine that is shut off', async () => {
      await world.fake.lifecyclePort.forceOff(machines.web);
      expect((await screenshot(machines.web)).statusCode).toBe(409);
    });
  });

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
        keyboardLayout: 'us',
        automation: { automation: 'idle', viewerInput: 'allow' },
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

  describe('POST console/clipboard', () => {
    const take = (ref: Ref, headers: Record<string, string> = admin) =>
      server.inject({
        method: 'POST',
        url: `${base(ref)}/clipboard`,
        headers,
      });

    it('moves the clipboard from SPICE at the next start', async () => {
      world.fake.configureConsole('a', machines.web.uuid, {
        vnc: 'socket',
        tablet: true,
        clipboard: 'spicevmc',
      });
      await world.fake.lifecyclePort.forceOff(machines.web);
      await world.fake.lifecyclePort.start(machines.web);
      const clipboard = async () => (await get(machines.web)).json().clipboard;
      expect(await clipboard()).toEqual({
        state: 'unavailable',
        reason: 'spice-agent-channel',
      });

      const response = await take(machines.web);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ appliesAt: 'next-start' });
      expect(await clipboard()).toEqual({
        state: 'unavailable',
        reason: 'restart-required',
      });

      await world.fake.lifecyclePort.forceOff(machines.web);
      await world.fake.lifecyclePort.start(machines.web);
      expect(await clipboard()).toEqual({
        state: 'agent-disconnected',
        reason: null,
      });
    });

    it('is not found for another owner', async () => {
      expect((await take(machines.db, bob)).statusCode).toBe(404);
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
        .runId;

      const response = await setUp(machines.web);
      const info = await get(machines.web);

      expect(response.json()).toEqual({ appliesAt: 'next-start' });
      expect(info.json().vnc).toEqual({
        state: 'restart-required',
        reason: null,
        hasPassword: null,
      });
      expect(
        (await world.fake.consolePort.getConsoleInfo(machines.web)).runId,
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

  describe('PUT console/settings', () => {
    it('sets the keyboard layout, which GET then reports', async () => {
      expect((await get(machines.db)).json().keyboardLayout).toBe('us');

      const response = await putSettings(machines.db, {
        keyboardLayout: 'fr',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ keyboardLayout: 'fr' });
      expect((await get(machines.db)).json().keyboardLayout).toBe('fr');
      expect((await get(machines.web)).json().keyboardLayout).toBe('us');
      expect(await storedLayout(machines.db)).toBe('fr');
    });

    it('accepts every layout of the keyboard tables', async () => {
      expect([...keyboardLayouts]).toEqual([...keyboardLayoutIds]);
      for (const keyboardLayout of keyboardLayoutIds) {
        const response = await putSettings(machines.db, { keyboardLayout });
        expect([keyboardLayout, response.statusCode]).toEqual([
          keyboardLayout,
          200,
        ]);
        expect((await get(machines.db)).json().keyboardLayout).toBe(
          keyboardLayout,
        );
      }
    });

    it('is open to the owner and to all, and 404 for another owner', async () => {
      expect(
        (await putSettings(machines.db, { keyboardLayout: 'de' }, bob))
          .statusCode,
      ).toBe(404);
      expect(
        (await putSettings(machines.ci, { keyboardLayout: 'de' }, alice))
          .statusCode,
      ).toBe(404);
      expect(
        (await putSettings(machines.db, { keyboardLayout: 'de' }, alice))
          .statusCode,
      ).toBe(200);
      expect(
        (await putSettings(machines.ci, { keyboardLayout: 'it' }, admin))
          .statusCode,
      ).toBe(200);
      expect(
        (await putSettings(machines.archive, { keyboardLayout: 'es' }, bob))
          .statusCode,
      ).toBe(200);
      expect(await storedLayout(machines.db)).toBe('de');
      expect(await storedLayout(machines.ci)).toBe('it');
      expect(await storedLayout(machines.archive)).toBe('es');
      // The refused calls changed nothing, for the owner who was refused too.
      expect((await get(machines.db, alice)).json().keyboardLayout).toBe('de');
    });

    it('answers 400 for a layout that is not in the list, and changes nothing', async () => {
      await putSettings(machines.db, { keyboardLayout: 'fr' });

      for (const payload of [
        { keyboardLayout: 'xx' },
        { keyboardLayout: 'FR' },
        { keyboardLayout: 'toString' },
        { keyboardLayout: '' },
        { keyboardLayout: null },
        { keyboardLayout: 7 },
        {},
        { keyboardLayout: 'de', extra: true },
      ]) {
        const response = await putSettings(machines.db, payload);
        expect([payload, response.statusCode]).toEqual([payload, 400]);
      }
      expect(await storedLayout(machines.db)).toBe('fr');
    });

    it('does not tell a user without access that the layout is wrong', async () => {
      expect(
        (await putSettings(machines.db, { keyboardLayout: 'fr' }, bob))
          .statusCode,
      ).toBe(404);
    });

    it('stores the default layout as no value, so a machine keeps no row of its own for it', async () => {
      // Without an owner, tags or note, the machine has no row at all.
      const unowned = machines.db;
      await world.metadata.assignOwner(
        { userId: 'admin', scope: 'all' },
        unowned,
        null,
      );
      expect(await storedLayout(unowned)).toBeUndefined();

      expect(
        (await putSettings(unowned, { keyboardLayout: 'us' })).json(),
      ).toEqual({ keyboardLayout: 'us' });
      expect(await storedLayout(unowned)).toBeUndefined();

      await putSettings(unowned, { keyboardLayout: 'pl' });
      expect(await storedLayout(unowned)).toBe('pl');
      await putSettings(unowned, { keyboardLayout: 'us' });
      expect(await storedLayout(unowned)).toBeUndefined();
    });

    it('keeps the row, and the layout, when the machine loses its owner', async () => {
      await putSettings(machines.db, { keyboardLayout: 'se' });

      await world.metadata.assignOwner(
        { userId: 'admin', scope: 'all' },
        machines.db,
        null,
      );

      expect(await storedLayout(machines.db)).toBe('se');
      expect((await get(machines.db, admin)).json().keyboardLayout).toBe('se');
    });

    it('keeps a layout across a restart of the store', async () => {
      await putSettings(machines.db, { keyboardLayout: 'ch-de' });
      const reloaded = new MachineMetadataStore(world.database.repository);

      await reloaded.onModuleInit();

      expect(reloaded.keyboardLayoutOf(machines.db)).toBe('ch-de');
    });

    it('reads a stored layout the tables no longer have as us', async () => {
      await world.database.db.query(
        "UPDATE virtual_machine_metadata SET keyboardLayout = 'retired' WHERE uuid = ?",
        [machines.db.uuid],
      );
      const reloaded = new MachineMetadataStore(world.database.repository);
      await reloaded.onModuleInit();

      expect(reloaded.keyboardLayoutOf(machines.db)).toBe('us');
    });

    it('answers 404 for an unknown machine and 503 while the host is down', async () => {
      const unknown = {
        hostId: 'a',
        uuid: '00000000-0000-4000-8000-00000000dead',
      };
      expect(
        (await putSettings(unknown, { keyboardLayout: 'fr' })).statusCode,
      ).toBe(404);

      world.fake.drop('a');
      const response = await putSettings(machines.db, { keyboardLayout: 'fr' });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ code: 'host_unavailable' });
      expect(await storedLayout(machines.db)).toBeNull();
    });

    it('needs no change slot: it answers during a restore', async () => {
      await world.admission.close();

      expect(
        (await putSettings(machines.db, { keyboardLayout: 'fr' })).statusCode,
      ).toBe(200);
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

    it('covers the info, screenshot, setup, clipboard and settings routes', () => {
      expect(
        routes()
          .map(({ method, url }) => `${method} ${url}`)
          .sort(),
      ).toEqual([
        `GET /virtual-machines/hosts/a/machines/${machines.db.uuid}/console`,
        `GET /virtual-machines/hosts/a/machines/${machines.db.uuid}/console/screenshot`,
        `POST /virtual-machines/hosts/a/machines/${machines.db.uuid}/console/clipboard`,
        `POST /virtual-machines/hosts/a/machines/${machines.db.uuid}/console/setup`,
        `PUT /virtual-machines/hosts/a/machines/${machines.db.uuid}/console/settings`,
      ]);
    });

    it('refuses all of them while the feature is off, without touching libvirt', async () => {
      featureEnabled = false;

      for (const { method, url } of routes()) {
        const response = await server.inject({
          method: method as 'GET' | 'POST' | 'PUT',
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
