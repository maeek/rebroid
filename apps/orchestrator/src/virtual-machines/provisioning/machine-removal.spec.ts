import { it, expect, vi } from 'vitest';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import {
  FakeDaemon,
  startTestHosts,
  until,
} from '@rebroid/libvirt-adapter/testing';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { HostChangeRunner } from '../lifecycle/host-change-runner';
import {
  noMachineActionJournal,
  userContext,
} from '../lifecycle/machine-actions';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import { MachineProvisioningService } from './machine-provisioning.service';
import { openZones } from '../../zones/testing/open-zones';

const context = userContext({ userId: 'admin', scope: 'all' });

/** The services over a daemon that speaks the RPC protocol, with the limits of a real one. */
const openDaemon = async (libVersion: number) => {
  const daemon = new FakeDaemon(2, libVersion);
  const hosts = await startTestHosts(new Map([['h', daemon.transport]]));
  const host = hosts.host('h');
  const { machineProvisioning, machineLifecycle, inventory } = host.ports;
  const { machines } = await inventory.readHostSnapshot('h');
  const getMachine = async (ref: MachineRef, signal?: AbortSignal) => ({
    host: {},
    machine: await inventory.getMachine(ref, signal),
  });
  const model = {
    assertVisible: () => undefined,
    getMachine: (_caller: unknown, ref: MachineRef, signal?: AbortSignal) =>
      getMachine(ref, signal),
    readFresh: getMachine,
    listMachines: () => ({ hosts: [], machines }),
    listMachineHardware: () => ({ host: {}, machines: [] }),
    hostStatus: () => ({}),
    machineRemoved: () => undefined,
  } as never;
  const changes = new HostChangeRunner(new InstanceAdmissionService());
  const claims = {
    observe: () => Promise.resolve(),
    release: () => Promise.resolve(),
  } as never;
  const lifecycle = new VirtualMachineLifecycleService(
    changes,
    machineLifecycle,
    model,
    claims,
    noMachineActionJournal,
    openZones(),
  );
  const service = new MachineProvisioningService(
    changes,
    machineProvisioning,
    machineLifecycle,
    {} as never,
    model,
    { update: () => Promise.resolve() } as never,
    claims,
    lifecycle,
    {} as never,
    {} as never,
    noMachineActionJournal,
  );
  return { daemon, host, machineLifecycle, service };
};

// From libvirt 11.0 a machine's definition cannot be read while a change of it hangs.
it.each([10_002_000, 12_010_000])(
  'deletes a machine by force while a change of it hangs, on libvirt %i',
  async (libVersion) => {
    const { daemon, host, machineLifecycle, service } =
      await openDaemon(libVersion);
    const [stuck, other] = daemon.machines;
    const ref = { hostId: 'h', uuid: stuck.uuid };
    daemon.hung.add(stuck.uuid);
    const hanging = machineLifecycle
      .shutdown(ref)
      .catch((error: unknown) => error);
    await until('the change to hang', () => daemon.waiting() > 0);
    // A read waits a second for the change: 50 ms here.
    const start = performance.now();
    const now = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(
      () => start + (now() - start) * 20,
    );

    await service.remove(context, ref, { volumes: [], forceOff: true });

    expect(daemon.machines).toEqual([other]);
    await hanging;
    daemon.dropConnections();
    await host.stop();
  },
  60_000,
);
