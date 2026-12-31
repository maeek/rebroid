import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import {
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import { MachineActionsController } from './machine-actions.controller';

const [seedA, seedB] = seedHosts(['a', 'b']);

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };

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
    server = await serveControllers({
      controllers: [MachineActionsController],
      providers: [
        { provide: InventoryReadModel, useValue: world.model },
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

  describe('errors', () => {
    it('answers an unknown action with 404 and a missing user with 400', async () => {
      expect((await post(machines.db, 'explode')).statusCode).toBe(404);
      expect((await post(machines.db, 'start', {})).statusCode).toBe(400);
    });
  });
});
