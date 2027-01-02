import type { ConfigService } from '@nestjs/config';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import type { InMemoryLibvirt } from '@rebroid/libvirt-adapter/testing';
import { OpenMachineLedger } from '../../open-machine-ledger/open-machine-ledger';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import {
  type MachineActionJournal,
  noMachineActionJournal,
} from '../lifecycle/machine-actions';
import { HostChangeRunner } from '../lifecycle/host-change-runner';
import { MachineClaims } from '../lifecycle/machine-claims.service';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import { newRecord } from '../metadata/machine-metadata.rules';
import { MachineMetadataStore } from '../metadata/machine-metadata.store';
import { openMetadataDatabase } from './metadata-database';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { inMemoryHostsPort } from '../../libvirt/testing/in-memory-hosts';
import { openZones } from '../../zones/testing/open-zones';

/**
 * The machines the lifecycle specs act on, as `seedHosts(['a', 'b'])` seeds
 * them. `a-web` runs, the others are shut off.
 */
export const lifecycleMachines = {
  /** Running, on host a. */
  web: { hostId: 'a', uuid: 'a0000000-0000-4000-8000-000000000001' },
  /** Shut off, on host a. */
  db: { hostId: 'a', uuid: 'a0000000-0000-4000-8000-000000000002' },
  /** Running, on host b. */
  ci: { hostId: 'b', uuid: 'b0000000-0000-4000-8000-000000000001' },
  /** Shut off, on host b. */
  archive: { hostId: 'b', uuid: 'b0000000-0000-4000-8000-000000000002' },
} as const;

/**
 * The real read model, ledger, claims, restore guard and lifecycle service over
 * `fake` (hosts `a` and `b` holding `seedHosts(['a', 'b'])`) and an in-memory
 * database. `a-web` and `a-db` belong to
 * alice, `b-ci` and `b-archive` to bob; machines defined later have no owner.
 * Open-device counts are scripted through `devices`.
 */
export const openLifecycleWorld = async (
  fake: InMemoryLibvirt,
  journal: MachineActionJournal = noMachineActionJournal,
  zones = openZones(),
) => {
  const database = await openMetadataDatabase();
  const enabled = new Set([VIRTUAL_MACHINES_FEATURE, 'feature.resource-quota']);
  const features = {
    isEnabled: (key: string) => enabled.has(key),
  };
  const store = new MachineMetadataStore(database.repository);
  const now = new Date();
  await database.repository.apply(
    [
      ['a', lifecycleMachines.web.uuid, 'alice'],
      ['a', lifecycleMachines.db.uuid, 'alice'],
      ['b', lifecycleMachines.ci.uuid, 'bob'],
      ['b', lifecycleMachines.archive.uuid, 'bob'],
    ].map(([hostId, uuid, ownerUserId]) => ({
      ...newRecord(hostId, uuid, now),
      ownerUserId,
    })),
    [],
  );
  await store.onModuleInit();
  const hosts = inMemoryHostsPort(fake);
  const model = new InventoryReadModel(
    hosts,
    fake.inventoryPort,
    fake.eventsPort,
    store,
  );
  const ledger = new OpenMachineLedger(features as never);
  /** Open devices per owner, as the device counter would report them. */
  const devices = new Map<string, number>();
  ledger.register('devices', (_manager, owner) =>
    Promise.resolve(owner === null ? 0 : (devices.get(owner) ?? 0)),
  );
  const claims = new MachineClaims(
    database.claims,
    ledger,
    features as never,
    model,
    hosts,
    fake.eventsPort,
  );
  const admission = new InstanceAdmissionService();
  const changes = new HostChangeRunner(admission);
  const lifecycle = new VirtualMachineLifecycleService(
    changes,
    fake.lifecyclePort,
    model,
    claims,
    journal,
    zones,
  );
  // Not initialised: it would observe the model and write orphan clocks. The
  // writes of owner, tags, note and console settings do not need it.
  const metadata = new MachineMetadataService(store, model, {
    get: () => undefined,
  } as unknown as ConfigService);
  model.onModuleInit();
  claims.onModuleInit();
  const world = {
    database,
    fake,
    hosts,
    store,
    metadata,
    model,
    ledger,
    claims,
    admission,
    changes,
    lifecycle,
    devices,
    enabled,
    /** Lets events, debounces and database writes settle. */
    flush: async () => {
      for (let turn = 0; turn < 6; turn += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    },
    /** The claimed machines as `host/uuid`, sorted. */
    claimed: async (): Promise<string[]> => {
      const rows = await database.db.query<{ hostId: string; uuid: string }[]>(
        'SELECT hostId, uuid FROM virtual_machine_claims ORDER BY hostId, uuid',
      );
      return rows.map(({ hostId, uuid }) => `${hostId}/${uuid}`);
    },
    /** Makes a user the owner of a machine. */
    own: async (ref: MachineRef, ownerUserId: string) => {
      await store.update([ref], (record) => ({
        ...(record ?? newRecord(ref.hostId, ref.uuid, new Date())),
        ownerUserId,
      }));
    },
    close: async () => {
      lifecycle.onModuleDestroy();
      claims.onModuleDestroy();
      model.onModuleDestroy();
      await database.db.destroy();
    },
  };
  await world.flush();
  return world;
};

export const keyOf = (ref: MachineRef) => `${ref.hostId}/${ref.uuid}`;
