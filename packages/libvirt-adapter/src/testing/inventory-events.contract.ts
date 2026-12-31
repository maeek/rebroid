import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  afterAll,
} from 'vitest';
import type { HostId } from '../contracts/libvirt-host';
import type {
  InventoryChange,
  LibvirtInventoryEventsPort,
} from '../contracts/libvirt-inventory-events.port';

/**
 * What a test does to a host to make libvirt send events. It addresses the
 * objects of a fresh `test:///default`: one running machine, one active
 * network and one active storage pool, which `machineUuid`, `networkUuid` and
 * `poolUuid` return. A binding implements it however it can: the daemon
 * integration suite runs `virsh` in the container, the in-memory fake calls
 * its own state.
 */
export interface InventoryEventActions {
  machineUuid(): Promise<string>;
  networkUuid(): Promise<string>;
  poolUuid(): Promise<string>;
  startMachine(uuid: string): Promise<void>;
  forceOffMachine(uuid: string): Promise<void>;
  pauseMachine(uuid: string): Promise<void>;
  resumeMachine(uuid: string): Promise<void>;
  /** Defines a stopped machine and returns its UUID. */
  defineMachine(name: string): Promise<string>;
  undefineMachine(uuid: string): Promise<void>;
  /** Changes the machine's title (a metadata change). */
  setMachineTitle(uuid: string, title: string): Promise<void>;
  startNetwork(uuid: string): Promise<void>;
  stopNetwork(uuid: string): Promise<void>;
  startPool(uuid: string): Promise<void>;
  stopPool(uuid: string): Promise<void>;
  refreshPool(uuid: string): Promise<void>;
}

/** @public */
export interface InventoryEventsContractHost {
  hostId: HostId;
  actions: InventoryEventActions;
}

export interface InventoryEventsContractHarness {
  events: LibvirtInventoryEventsPort;
  /** Two hosts that are connected and subscribed, each in the state of a fresh `test:///default`. */
  hosts: readonly [InventoryEventsContractHost, InventoryEventsContractHost];
  /**
   * Restarts the daemon behind a host, which resets its state to a fresh
   * `test:///default`, and resolves when the daemon accepts connections again.
   * Leave it out where there is no daemon to restart; the restart case is then
   * skipped.
   */
  restart?(hostId: HostId): Promise<void>;
  /** Releases everything the harness started. */
  close(): Promise<void>;
}

export type InventoryEventsContractFactory =
  () => Promise<InventoryEventsContractHarness>;

const TIMEOUT_MS = 60_000;

/**
 * The event half of the binding-agnostic adapter contract. Run it against any
 * binding of `LibvirtInventoryEventsPort`: the real daemons (integration
 * suite) and the in-memory fake. `factory` builds a fresh harness for the
 * whole suite.
 */
export const describeInventoryEventsContract = (
  name: string,
  factory: InventoryEventsContractFactory,
): void => {
  describe(`${name}: inventory events`, () => {
    let harness: InventoryEventsContractHarness;
    let changes: InventoryChange[];
    let unsubscribe: () => void;

    beforeAll(async () => {
      harness = await factory();
    }, TIMEOUT_MS);

    afterAll(async () => {
      await harness?.close();
    }, TIMEOUT_MS);

    beforeEach(() => {
      changes = [];
      unsubscribe = harness.events.subscribe((change) => changes.push(change));
    });

    afterEach(() => {
      unsubscribe();
    });

    const waitFor = async (
      describeChange: string,
      predicate: (change: InventoryChange) => boolean,
    ): Promise<InventoryChange> => {
      const deadline = Date.now() + TIMEOUT_MS - 5_000;
      for (;;) {
        const found = changes.find(predicate);
        if (found) return found;
        if (Date.now() > deadline) {
          throw new Error(
            `Timed out waiting for ${describeChange}; saw ${JSON.stringify(changes)}`,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };

    const object = (
      hostId: HostId,
      kind: 'machine' | 'network' | 'storage-pool',
      uuid: string,
      change: string,
    ) => ({ hostId, kind, uuid, change });

    const expectChange = (
      hostId: HostId,
      kind: 'machine' | 'network' | 'storage-pool',
      uuid: string,
      change: string,
    ) =>
      waitFor(
        `${kind} ${uuid} ${change} on ${hostId}`,
        (candidate) =>
          'uuid' in candidate &&
          candidate.hostId === hostId &&
          candidate.kind === kind &&
          candidate.uuid === uuid &&
          candidate.change === change,
      );

    it(
      'reports the changes of a machine as it stops, starts, pauses and resumes',
      async () => {
        const [{ hostId, actions }] = harness.hosts;
        const uuid = await actions.machineUuid();

        await actions.forceOffMachine(uuid);
        await expectChange(hostId, 'machine', uuid, 'stopped');
        await actions.startMachine(uuid);
        await expectChange(hostId, 'machine', uuid, 'started');
        await actions.pauseMachine(uuid);
        await expectChange(hostId, 'machine', uuid, 'paused');
        await actions.resumeMachine(uuid);
        await expectChange(hostId, 'machine', uuid, 'resumed');
      },
      TIMEOUT_MS,
    );

    it(
      'reports a machine being defined and undefined, and a metadata change as config',
      async () => {
        const [{ hostId, actions }] = harness.hosts;

        const uuid = await actions.defineMachine('contract-machine');
        await expectChange(hostId, 'machine', uuid, 'defined');
        await actions.setMachineTitle(uuid, 'A new title');
        await expectChange(hostId, 'machine', uuid, 'config');
        await actions.undefineMachine(uuid);
        await expectChange(hostId, 'machine', uuid, 'undefined');
      },
      TIMEOUT_MS,
    );

    it(
      'reports network lifecycle',
      async () => {
        const [{ hostId, actions }] = harness.hosts;
        const uuid = await actions.networkUuid();

        await actions.stopNetwork(uuid);
        await expectChange(hostId, 'network', uuid, 'stopped');
        await actions.startNetwork(uuid);
        await expectChange(hostId, 'network', uuid, 'started');
      },
      TIMEOUT_MS,
    );

    it(
      'reports storage pool lifecycle and refresh',
      async () => {
        const [{ hostId, actions }] = harness.hosts;
        const uuid = await actions.poolUuid();

        await actions.refreshPool(uuid);
        await expectChange(hostId, 'storage-pool', uuid, 'config');
        await actions.stopPool(uuid);
        await expectChange(hostId, 'storage-pool', uuid, 'stopped');
        await actions.startPool(uuid);
        await expectChange(hostId, 'storage-pool', uuid, 'started');
      },
      TIMEOUT_MS,
    );

    it(
      'keeps hosts apart: a change carries its own host and never the other',
      async () => {
        const [first, second] = harness.hosts;
        const firstUuid = await first.actions.machineUuid();
        const secondUuid = await second.actions.machineUuid();

        await first.actions.forceOffMachine(firstUuid);
        await expectChange(first.hostId, 'machine', firstUuid, 'stopped');
        // The second host has seen nothing yet, even though both run the same fixture.
        expect(
          changes.filter(({ hostId }) => hostId === second.hostId),
        ).toEqual([]);

        await second.actions.pauseMachine(secondUuid);
        await expectChange(second.hostId, 'machine', secondUuid, 'paused');
        expect(changes.filter(({ hostId }) => hostId === first.hostId)).toEqual(
          [object(first.hostId, 'machine', firstUuid, 'stopped')],
        );

        await first.actions.startMachine(firstUuid);
        await second.actions.resumeMachine(secondUuid);
        await expectChange(first.hostId, 'machine', firstUuid, 'started');
        await expectChange(second.hostId, 'machine', secondUuid, 'resumed');
      },
      TIMEOUT_MS,
    );

    it(
      'reports disconnected then resynced for the host whose daemon restarted, and keeps working',
      async () => {
        if (!harness.restart) return;
        const [first, second] = harness.hosts;

        await harness.restart(first.hostId);
        await waitFor(
          'the restarted host to be disconnected',
          (change) =>
            change.hostId === first.hostId && change.kind === 'disconnected',
        );
        await waitFor(
          'the restarted host to resync after it',
          (change) =>
            change.hostId === first.hostId &&
            change.kind === 'resynced' &&
            changes.indexOf(change) >
              changes.findIndex(
                (other) =>
                  other.hostId === first.hostId &&
                  other.kind === 'disconnected',
              ),
        );
        // The other daemon kept running: nothing happened to its connection.
        expect(
          changes.filter(
            ({ hostId, kind }) =>
              hostId === second.hostId &&
              (kind === 'disconnected' || kind === 'resynced'),
          ),
        ).toEqual([]);

        // Subscriptions work again: a fresh daemon starts with its machine running.
        const uuid = await first.actions.machineUuid();
        await first.actions.forceOffMachine(uuid);
        await expectChange(first.hostId, 'machine', uuid, 'stopped');
      },
      TIMEOUT_MS * 2,
    );
  });
};
