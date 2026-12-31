import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import { LIBVIRT_CONSOLE } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { ConsoleAutomationState } from '../console/automation/console-automation-state';
import { VmConsoleService } from '../console/vm-console.service';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import {
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import { VmConsoleController } from './vm-console.controller';

const [seedA, seedB] = seedHosts(['a', 'b']);

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };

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

  describe('GET console/screenshot', () => {
    const screenshot = (ref: Ref, headers: Record<string, string> = admin) =>
      server.inject({
        method: 'GET',
        url: `${base(ref)}/screenshot`,
        headers,
      });

    it('does not show the last picture of a machine that has stopped since', async () => {
      expect((await screenshot(machines.web)).statusCode).toBe(200);
      await world.fake.lifecyclePort.forceOff(machines.web);
      await world.model.readFresh(machines.web);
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
  });

  describe('POST console/setup', () => {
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
  });
});
