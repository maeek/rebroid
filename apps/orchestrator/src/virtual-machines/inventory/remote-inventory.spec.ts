import { describe, it, expect, afterEach, vi } from 'vitest';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { LibvirtHost } from '@rebroid/libvirt-adapter';
import type { MachineState } from '@rebroid/libvirt-adapter/contracts';
import {
  InMemoryLibvirt,
  seedHosts,
  until,
} from '@rebroid/libvirt-adapter/testing';
import type { LibvirtHostsPort } from '../../libvirt/contracts/libvirt-hosts.port';
import {
  type AgentLoopback,
  startAgentLoopback,
} from '../../libvirt/testing/agent-loopback';
import { PulseHistoryService } from '../pulses/pulse-history.service';
import type { Caller } from '../scope/caller';
import { InventoryReadModel } from './inventory-read-model.service';

const [seedA, seedB] = seedHosts(['a', 'b']);
const web = { hostId: 'a', uuid: seedA.machines[0].uuid };
const db = { hostId: 'a', uuid: seedA.machines[1].uuid };
const admin: Caller = { userId: 'admin', scope: 'all' };

describe('the inventory of hosts behind agents', () => {
  vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

  let fake: InMemoryLibvirt;
  let loopback: AgentLoopback;
  let model: InventoryReadModel;

  const start = async (
    changeHost: (host: LibvirtHost) => LibvirtHost = (host) => host,
    asAgent?: Parameters<typeof startAgentLoopback>[1],
  ) => {
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    loopback = await startAgentLoopback(
      [changeHost(fake.hostView('a')), fake.hostView('b')],
      asAgent,
    );
    const hosts: Pick<LibvirtHostsPort, 'list' | 'isLoaded' | 'subscribe'> = {
      list: () =>
        fake.list().map((host) => ({
          ...host,
          state: loopback.remote(host.id).state(),
        })),
      isLoaded: () => true,
      subscribe: (listener) => {
        const stops = ['a', 'b'].map((hostId) =>
          loopback.remote(hostId).subscribe((event) => {
            if (event.type === 'state') listener(hostId, event.state);
          }),
        );
        return () => stops.forEach((stop) => stop());
      },
    };
    model = new InventoryReadModel(
      hosts as LibvirtHostsPort,
      loopback.ports.inventory,
      loopback.events,
      { ownerOf: () => null },
    );
    model.onModuleInit();
  };

  const isLive = (hostId: string) => () =>
    model.snapshotOf(hostId)?.live === true;
  const stateOf = (ref: { hostId: string; uuid: string }) =>
    model
      .snapshotAll()
      .machines.find(
        ({ hostId, uuid }) => hostId === ref.hostId && uuid === ref.uuid,
      )?.state;

  afterEach(async () => {
    vi.restoreAllMocks();
    model.onModuleDestroy();
    await loopback.close();
  });

  it('keeps the last state while the link is cut and is fresh once it is back', async () => {
    await start();
    await until('both hosts', () => isLive('a')() && isLive('b')());

    loopback.cut('a');
    await until('the loss', () => !isLive('a')());
    fake.startMachine('a', db.uuid);

    expect(stateOf(db)).toBe('shutoff');
    expect(isLive('b')()).toBe(true);

    loopback.restore('a');
    await until('host a', isLive('a'));
    expect(stateOf(db)).toBe('running');
  });

  it('leaves the lists of the other hosts intact when one reports an unknown state', async () => {
    let state: MachineState | 'levitating' = 'running';
    await start((host) => ({
      ...host,
      ports: {
        ...host.ports,
        inventory: {
          ...host.ports.inventory,
          readHostSnapshot: async (hostId, signal) => {
            const snapshot = await fake.readHostSnapshot(hostId, signal);
            const machines = snapshot.machines.map((machine) => ({
              ...machine,
              state: state as MachineState,
            }));
            return { ...snapshot, machines };
          },
        },
      },
    }));
    await until('both hosts', () => isLive('a')() && isLive('b')());

    state = 'levitating';
    fake.restart('a');
    await until(
      'host a to be refused',
      () => loopback.remote('a').state().state === 'unreachable',
    );
    fake.startMachine('b', seedB.machines[1].uuid);
    await until(
      'the change on host b',
      () =>
        stateOf({ hostId: 'b', uuid: seedB.machines[1].uuid }) === 'running',
    );

    expect(loopback.remote('a').state()).toMatchObject({
      reason: { code: 'protocol-error' },
    });
    expect(isLive('a')()).toBe(false);
    expect(isLive('b')()).toBe(true);
    // Host a keeps what was known of it.
    expect(stateOf(web)).toBe('running');
    expect(
      model
        .listMachines(admin)
        .machines.map(({ uuid }) => uuid)
        .sort(),
    ).toEqual(
      [...seedA.machines, ...seedB.machines].map(({ uuid }) => uuid).sort(),
    );
  });

  it('counts a sample as fresh when the clock of its agent is an hour off', async () => {
    const agentClock = new AsyncLocalStorage<number>();
    const now = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(
      () => now() + (agentClock.getStore() ?? 0),
    );
    const agentTimes: number[] = [];
    await start(
      (host) => ({
        ...host,
        ports: {
          ...host.ports,
          inventory: {
            ...host.ports.inventory,
            readHostSnapshot: (hostId, signal) =>
              fake.readHostSnapshot(hostId, signal),
            getMachineStats: async (ref, signal) => {
              const stats = await fake.getMachineStats(ref, signal);
              if (stats) agentTimes.push(stats.sampledAtMs);
              return stats;
            },
          },
        },
      }),
      (work) => agentClock.run(-60 * 60_000, work),
    );
    await until('host a', isLive('a'));
    const pulses = new PulseHistoryService(
      model,
      { openMachines: () => [] } as never,
      loopback.ports.inventory,
    );
    const read = () => pulses.read(admin, { machines: [web] });

    await read();
    const calls = fake.callCount('getMachineStats', 'a');
    await read();
    expect(fake.callCount('getMachineStats', 'a')).toBe(calls);
    expect(agentTimes[0]).toBeLessThan(now() - 59 * 60_000);
  });
});
