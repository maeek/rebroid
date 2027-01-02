import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { ConsoleSessionService } from '../console/sessions/console-session.service';
import { PulseHistoryService } from '../pulses/pulse-history.service';
import { Logger, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import {
  LIBVIRT_INVENTORY_EVENTS,
  LIBVIRT_INVENTORY,
} from '@rebroid/libvirt-adapter/contracts';
import { LIBVIRT_HOSTS } from '../../libvirt/contracts/libvirt-hosts.port';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { GuestToolsService } from '../guest-tools/guest-tools.service';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { MACHINE_OWNERSHIP } from '../inventory/machine-ownership';
import { newRecord } from '../metadata/machine-metadata.rules';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import { MachineMetadataStore } from '../metadata/machine-metadata.store';
import { MachineMetricsService } from '../metrics/machine-metrics.service';
import { openMetadataDatabase } from '../testing/metadata-database';
import { HostInventoryController } from './host-inventory.controller';
import { HostsController } from './hosts.controller';
import { MachineOwnersController } from './machine-owners.controller';
import { MachinesController } from './machines.controller';
import { inMemoryHostsPort } from '../../libvirt/testing/in-memory-hosts';
import { ZONES } from '../../zones/contracts/zones.port';
import { openZones } from '../../zones/testing/open-zones';

const [seedA, seedB] = seedHosts(['a', 'b']);
const web = seedA.machines[0];
const images = seedA.pools[0];

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };

const gatedControllers = [MachinesController, HostInventoryController];

/** A valid body for the routes that take one. */
const bodyOf = (url: string) => {
  if (url.endsWith('/metadata')) return { tags: ['t'], note: 'n' };
  if (url.endsWith('/owner')) return { ownerUserId: 'alice' };
  if (url.endsWith('/pulses'))
    return { machines: [{ hostId: 'a', uuid: web.uuid }] };
  return undefined;
};

interface Route {
  method: string;
  url: string;
}

/** Every route a controller declares, with path parameters filled in. */
const routesOf = (controller: new (...args: never[]) => object): Route[] => {
  const base = Reflect.getMetadata(PATH_METADATA, controller) as string;
  const routes: Route[] = [];
  for (const name of Object.getOwnPropertyNames(controller.prototype)) {
    const handler = (controller.prototype as Record<string, unknown>)[name];
    if (typeof handler !== 'function') continue;
    const path = Reflect.getMetadata(PATH_METADATA, handler) as
      string | undefined;
    const method = Reflect.getMetadata(METHOD_METADATA, handler) as
      RequestMethod | undefined;
    if (path === undefined || method === undefined) continue;
    const url = `/${[base, path].filter(Boolean).join('/')}`
      .replace(':hostId', 'a')
      .replace(':poolUuid', images.uuid)
      .replace(':uuid', web.uuid);
    routes.push({ method: RequestMethod[method], url });
  }
  return routes;
};

describe('virtual machines read API', () => {
  let server: NestFastifyApplication;
  let fake: InMemoryLibvirt;
  let featureEnabled: boolean;
  let metadataDb: Awaited<ReturnType<typeof openMetadataDatabase>>;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    featureEnabled = true;
    metadataDb = await openMetadataDatabase();
    const now = new Date();
    await metadataDb.repository.apply(
      [
        {
          ...newRecord('a', web.uuid, now),
          ownerUserId: 'alice',
          tags: ['prod'],
          note: 'front end',
        },
        { ...newRecord('b', seedB.machines[0].uuid, now), ownerUserId: 'bob' },
      ],
      [],
    );
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    server = await serveControllers({
      controllers: [
        HostsController,
        MachineOwnersController,
        ...gatedControllers,
      ],
      providers: [
        InventoryReadModel,
        { provide: LIBVIRT_HOSTS, useValue: inMemoryHostsPort(fake) },
        { provide: LIBVIRT_INVENTORY, useValue: fake.inventoryPort },
        { provide: ZONES, useValue: openZones() },
        { provide: LIBVIRT_INVENTORY_EVENTS, useValue: fake.eventsPort },
        metadataDb.repositoryProvider,
        MachineMetadataStore,
        { provide: MACHINE_OWNERSHIP, useExisting: MachineMetadataStore },
        MachineMetadataService,
        PulseHistoryService,
        {
          provide: MachineMetricsService,
          useValue: {
            metrics: () => Promise.resolve({ state: 'measured', at: [] }),
          },
        },
        {
          provide: GuestToolsService,
          useValue: { approvedIn: () => Promise.resolve(['tools.iso']) },
        },
        {
          provide: ConsoleSessionService,
          useValue: { openMachines: () => [] },
        },
        { provide: ConfigService, useValue: { get: () => 30 } },
      ],
      features: {
        assertEnabled: () => {
          if (!featureEnabled) {
            throw new FeatureDisabledException('feature.virtual-machines');
          }
        },
        isEnabled: () => featureEnabled,
        subscribe: () => () => true,
      },
    });
    await server.get(MachineMetadataStore).onModuleInit();
    server.get(MachineMetadataService).onModuleInit();
    server.get(InventoryReadModel).onModuleInit();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  afterEach(async () => {
    await server.close();
    await metadataDb.db.destroy();
  });

  const get = (url: string, headers: Record<string, string> = admin) =>
    server.inject({ method: 'GET', url, headers });

  describe('machines', () => {
    it('reads machine XML without secrets', async () => {
      const response = await get(
        `/virtual-machines/hosts/a/machines/${web.uuid}/xml`,
      );

      expect(response.statusCode).toBe(200);
      expect(response.json().xml).toContain(web.uuid);
      expect(response.json().xml).not.toContain('a-web-console-secret');
    });
  });

  describe('feature guard', () => {
    it('answers every one of those routes while the feature is on', async () => {
      for (const { method, url } of gatedControllers.flatMap(routesOf)) {
        const response = await server.inject({
          method: method as 'GET',
          url,
          headers: admin,
          payload: bodyOf(url),
        });
        expect([method, url, response.statusCode < 300]).toEqual([
          method,
          url,
          true,
        ]);
      }
    });
  });
});
