import type { InventoryEventActions } from './inventory-events.contract';
import type { TestDaemon } from './test-daemon';

/**
 * Triggers inventory events on a test daemon the way an operator would, with
 * `virsh` in its container. The libvirt-rpc package exposes only the read
 * procedures the adapter uses, so the lifecycle calls of ticket 11 do not
 * exist yet; this stands in for them in the contract suite.
 */
export const virshEventActions = (
  daemon: TestDaemon,
): InventoryEventActions => {
  const uuidOf = async (command: string, name: string) =>
    (await daemon.virsh(command, name)).trim();
  const run = async (...args: string[]) => {
    await daemon.virsh(...args);
  };
  return {
    machineUuid: () => uuidOf('domuuid', 'test'),
    networkUuid: () => uuidOf('net-uuid', 'default'),
    poolUuid: () => uuidOf('pool-uuid', 'default-pool'),
    startMachine: (uuid) => run('start', uuid),
    forceOffMachine: (uuid) => run('destroy', uuid),
    pauseMachine: (uuid) => run('suspend', uuid),
    resumeMachine: (uuid) => run('resume', uuid),
    defineMachine: (name) => daemon.defineDomain(name),
    undefineMachine: (uuid) => run('undefine', uuid),
    setMachineTitle: (uuid, title) =>
      run('desc', uuid, '--title', '--new-desc', title),
    startNetwork: (uuid) => run('net-start', uuid),
    stopNetwork: (uuid) => run('net-destroy', uuid),
    startPool: (uuid) => run('pool-start', uuid),
    stopPool: (uuid) => run('pool-destroy', uuid),
    refreshPool: (uuid) => run('pool-refresh', uuid),
  };
};
