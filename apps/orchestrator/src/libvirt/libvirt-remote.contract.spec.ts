import type { HostId } from '@rebroid/libvirt-adapter/contracts';
import {
  type ConsoleContractSpec,
  defaultFakeConsole,
  describeConsoleContract,
  describeInventoryContract,
  describeInventoryEventsContract,
  describeLifecycleContract,
  type FakeConsoleConfig,
  freshHostSeed,
  InMemoryLibvirt,
  type InventoryEventActions,
  seedHosts,
} from '@rebroid/libvirt-adapter/testing';
import { startAgentLoopback } from './testing/agent-loopback';

// The suites the adapter runs against real daemons, with an agent and an mTLS
// link between the caller and each host.
const ids = ['h1', 'h2'] as const;

const linked = async (fake: InMemoryLibvirt) =>
  startAgentLoopback(ids.map((id) => fake.hostView(id)));

const freshHosts = () =>
  new InMemoryLibvirt(ids.map((id) => ({ id, seed: freshHostSeed(id) })));

describeInventoryContract('a host behind an agent', async () => {
  const hosts = seedHosts([...ids]);
  const { ports, close } = await linked(
    new InMemoryLibvirt(hosts.map((seed) => ({ id: seed.id, seed }))),
  );
  return {
    inventory: ports.inventory,
    hosts,
    unknownHostId: 'nope',
    dispose: close,
  };
});

describeLifecycleContract('a host behind an agent', async () => {
  const fake = freshHosts();
  const { ports, close } = await linked(fake);
  return {
    lifecycle: ports.machineLifecycle,
    inventory: ports.inventory,
    hostId: 'h1',
    unknownHostId: 'nope',
    defineMachine: async (name) => fake.defineMachine('h1', { name }),
    dispose: close,
  };
});

const actionsFor = (
  fake: InMemoryLibvirt,
  hostId: HostId,
): InventoryEventActions => {
  const seed = freshHostSeed(hostId);
  return {
    machineUuid: async () => seed.machines[0].uuid,
    networkUuid: async () => seed.networks[0].uuid,
    poolUuid: async () => seed.pools[0].uuid,
    startMachine: async (uuid) => fake.startMachine(hostId, uuid),
    forceOffMachine: async (uuid) => fake.forceOffMachine(hostId, uuid),
    pauseMachine: async (uuid) => fake.pauseMachine(hostId, uuid),
    resumeMachine: async (uuid) => fake.resumeMachine(hostId, uuid),
    defineMachine: async (name) => fake.defineMachine(hostId, { name }),
    undefineMachine: async (uuid) => fake.undefineMachine(hostId, uuid),
    setMachineTitle: async (uuid, title) =>
      fake.setMachineTitle(hostId, uuid, title),
    startNetwork: async (uuid) => fake.startNetwork(hostId, uuid),
    stopNetwork: async (uuid) => fake.stopNetwork(hostId, uuid),
    startPool: async (uuid) => fake.startPool(hostId, uuid),
    stopPool: async (uuid) => fake.stopPool(hostId, uuid),
    refreshPool: async (uuid) => fake.refreshPool(hostId, uuid),
  };
};

describeInventoryEventsContract('a host behind an agent', async () => {
  const fake = freshHosts();
  const { events, close } = await linked(fake);
  return {
    events,
    hosts: [
      { hostId: ids[0], actions: actionsFor(fake, ids[0]) },
      { hostId: ids[1], actions: actionsFor(fake, ids[1]) },
    ],
    restart: async (hostId) => fake.restart(hostId),
    close,
  };
});

const consoleOf = (spec: ConsoleContractSpec): FakeConsoleConfig => ({
  ...defaultFakeConsole(),
  ...spec,
  password: spec.password ?? null,
  clipboard: spec.clipboard ?? 'none',
  tablet: spec.tablet ?? false,
});

describeConsoleContract('a host behind an agent', async () => {
  const fake = freshHosts();
  const { ports, close } = await linked(fake);
  return {
    console: ports.console,
    lifecycle: ports.machineLifecycle,
    hostId: 'h1',
    transport: 'agent',
    unknownHostId: 'nope',
    defineMachine: async (name, spec) => {
      const uuid = fake.defineMachine('h1', { name });
      fake.configureConsole('h1', uuid, consoleOf(spec));
      return uuid;
    },
    redefineMachine: async (uuid, spec) =>
      fake.configureConsole('h1', uuid, consoleOf(spec)),
    undefineWhileRunning: async (uuid) =>
      fake.undefineRunningMachine('h1', uuid),
    dispose: close,
  };
});
