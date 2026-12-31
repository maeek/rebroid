import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
import { MAX_LINE_BYTES, type ServedOperation } from '@rebroid/agent-protocol';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { LibvirtHost } from '../libvirt-host';
import { buildPorts } from '../operations/port-methods';
import { createRemoteLibvirt } from '../remote-libvirt';
import { FakeAgents, sessionOver } from '../testing/fake-agents';
import { freshHostSeed, InMemoryLibvirt } from '../testing/in-memory-libvirt';
import { until } from '../testing/until';
import { libvirtAgentService } from './agent-service';
import type { InventoryFrame } from './inventory-frames';

const CLOCK_OFFSET_MS = 5_000;

const seed = freshHostSeed('h1');
const machine = { hostId: 'h1', uuid: seed.machines[0].uuid };

const linked = async (host: LibvirtHost): Promise<LibvirtHost> => {
  const agents = new FakeAgents();
  const remote = createRemoteLibvirt({ hostId: 'h1', agents });
  remote.start();
  agents.connect(sessionOver(libvirtAgentService(host), CLOCK_OFFSET_MS));
  await until(
    'the host to connect',
    () => remote.state().state === 'connected',
  );
  return remote;
};

describe('every operation, from the caller to the adapter and back', () => {
  const answer = vi.fn<(...args: [string, unknown[]]) => Promise<unknown>>();
  let remote: LibvirtHost;

  beforeAll(async () => {
    const host = new InMemoryLibvirt([{ id: 'h1' }]).hostView('h1');
    remote = await linked({
      ...host,
      ports: buildPorts(
        (port, method) =>
          (...parameters) =>
            answer(`${port}.${method}`, parameters),
      ),
    });
  });

  it.each([0, 65_536, 22.5, -1])(
    'console.openGuest refuses the port %s on the agent',
    async (port) => {
      answer.mockReset();
      await expect(
        remote.ports.console.openGuest(machine, 7, port),
      ).rejects.toMatchObject({ kind: 'Failed' });
      expect(answer).not.toHaveBeenCalled();
    },
  );

  it('refuses another host than its own', async () => {
    answer.mockReset();
    await expect(
      remote.ports.inventory.listNetworks('h2'),
    ).rejects.toMatchObject({ kind: 'Failed' });
    await expect(
      remote.ports.machineLifecycle.start({ ...machine, hostId: 'h2' }),
    ).rejects.toMatchObject({ kind: 'Failed' });
    expect(answer).not.toHaveBeenCalled();
  });

  it('keeps an unexpected cause to itself', async () => {
    answer.mockReset().mockRejectedValue(new Error('EACCES /etc/secret'));
    await expect(
      remote.ports.machineLifecycle.start(machine),
    ).rejects.toStrictEqual(new LibvirtAdapterError('Failed'));
  });
});

describe('the inventory feed', () => {
  let fake: InMemoryLibvirt;
  let host: LibvirtHost;
  let frames: InventoryFrame[];
  let ending: AbortController;

  const open = () => {
    const { feed } = libvirtAgentService(host).operations[
      'libvirt.inventory.watch'
    ] as Extract<ServedOperation, { kind: 'feed' }>;
    feed((frame) => frames.push(frame as InventoryFrame), ending.signal);
  };
  const types = () => frames.map(({ type }) => type);
  const ended = () => until('the snapshot', () => types().includes('snapshot'));

  beforeEach(() => {
    fake = new InMemoryLibvirt([{ id: 'h1', seed }]);
    host = fake.hostView('h1');
    frames = [];
    ending = new AbortController();
  });
  afterEach(() => ending.abort());

  it('says why there is no snapshot', async () => {
    host = {
      ...host,
      ports: {
        ...host.ports,
        inventory: {
          ...host.ports.inventory,
          readHostSnapshot: () =>
            Promise.reject(new LibvirtAdapterError('Timeout')),
        },
      },
    };
    open();
    await ended();
    expect(frames.slice(1)).toEqual([
      { type: 'resynced' },
      {
        type: 'snapshot',
        error: expect.objectContaining({ type: 'libvirt', kind: 'Timeout' }),
      },
    ]);
  });

  it('sends no part of a snapshot over the limits', async () => {
    const snapshot = await host.ports.inventory.readHostSnapshot('h1');
    snapshot.machines[0].name = 'x'.repeat(MAX_LINE_BYTES);
    host = {
      ...host,
      ports: {
        ...host.ports,
        inventory: {
          ...host.ports.inventory,
          readHostSnapshot: async () => snapshot,
        },
      },
    };
    open();
    await ended();
    expect(types()).toEqual(['host', 'resynced', 'snapshot']);
    expect(frames[2]).toMatchObject({ error: { kind: 'Failed' } });
  });

  it('sends only the newest snapshot when the host resyncs during a read', async () => {
    const release = fake.hold('readHostSnapshot', 'h1');
    open();
    fake.restart('h1');
    release();
    await ended();
    expect(types().filter((type) => type === 'resynced')).toHaveLength(2);
    expect(types().slice(-4)).toEqual([
      'machine',
      'network',
      'pool',
      'snapshot',
    ]);
    expect(types().filter((type) => type === 'machine')).toHaveLength(1);
  });

  it('ends its subscription with the feed', async () => {
    open();
    await ended();
    ending.abort();
    const sent = frames.length;
    fake.forceOffMachine('h1', machine.uuid);
    expect(frames).toHaveLength(sent);
  });
});
