import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
import { PassThrough, Readable } from 'node:stream';
import { MAX_LINE_BYTES, type ServedOperation } from '@rebroid/agent-protocol';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { MachineTuningInputError } from '../contracts/libvirt-machine-tuning';
import type { LibvirtHost } from '../libvirt-host';
import { createLocalLibvirt } from '../local-libvirt';
import { libvirtOperations } from '../operations/libvirt-operations';
import { buildPorts, portMethodOf } from '../operations/port-methods';
import { createRemoteLibvirt } from '../remote-libvirt';
import { FakeAgents, sessionOver } from '../testing/fake-agents';
import { freshHostSeed, InMemoryLibvirt } from '../testing/in-memory-libvirt';
import { operationSamples } from '../testing/operation-samples';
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

const samples = Object.entries(libvirtOperations).flatMap(([port, methods]) =>
  Object.entries(methods).map(([method, spec]) => ({
    port,
    method,
    kind: spec.kind,
    argCount: spec.args.length,
    agentTime: 'agentTime' in spec ? spec.agentTime : undefined,
    ...(
      operationSamples as unknown as Record<
        string,
        Record<string, { args: unknown[]; result: unknown }>
      >
    )[port][method],
  })),
);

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

  it.each(samples.filter(({ kind }) => kind === 'read' || kind === 'change'))(
    '$port.$method',
    async ({ port, method, argCount, args, result, agentTime }) => {
      answer.mockReset().mockResolvedValue(result);
      const { signal } = new AbortController();

      const missing = Array(argCount - args.length).fill(undefined);
      const call = portMethodOf(remote.ports, port, method);
      const answered = await call(...args, ...missing, signal);

      const expected =
        agentTime === undefined
          ? result
          : {
              ...(result as object),
              [agentTime]:
                (result as Record<string, number>)[agentTime] + CLOCK_OFFSET_MS,
            };
      expect(answered).toStrictEqual(expected);
      const [name, parameters] = answer.mock.calls[0];
      expect(name).toBe(`${port}.${method}`);
      expect(parameters.slice(0, args.length)).toStrictEqual(args);
      expect(parameters).toHaveLength(argCount + 1);
      expect(parameters.at(-1)).toBeInstanceOf(AbortSignal);
    },
  );

  it('console.openVnc', async () => {
    const stream = new PassThrough();
    answer.mockReset().mockResolvedValue({ stream, transport: 'local' });
    await expect(remote.ports.console.openVnc(machine, 7)).resolves.toEqual({
      stream,
      transport: 'agent',
    });
    expect(answer.mock.calls[0][1]).toEqual([
      machine,
      7,
      expect.any(AbortSignal),
    ]);
  });

  it.each([null, '192.168.122.17'])(
    'console.openRdp with the address %s',
    async (address) => {
      const stream = new PassThrough();
      answer.mockReset().mockResolvedValue({ stream, transport: 'local' });
      await expect(
        remote.ports.console.openRdp(machine, 7, address),
      ).resolves.toEqual({ stream, transport: 'agent' });
      expect(answer.mock.calls[0][1]).toEqual([
        machine,
        7,
        address,
        expect.any(AbortSignal),
      ]);
    },
  );

  it('console.openGuest', async () => {
    const stream = new PassThrough();
    answer.mockReset().mockResolvedValue({ stream, transport: 'local' });
    await expect(
      remote.ports.console.openGuest(machine, 7, 5900),
    ).resolves.toEqual({ stream, transport: 'agent' });
    expect(answer.mock.calls[0][1]).toEqual([
      machine,
      7,
      5900,
      expect.any(AbortSignal),
    ]);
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

  it('storagePools.uploadVolume', async () => {
    answer.mockReset().mockResolvedValue(undefined);
    const pool = { hostId: 'h1', uuid: seed.pools[0].uuid };
    const spec = { name: 'a.img', sizeBytes: 2 };
    const body = Readable.from([Buffer.from('ab')]);
    await remote.ports.storagePools.uploadVolume(pool, spec, body);
    expect(answer.mock.calls[0][1]).toEqual([
      pool,
      spec,
      body,
      expect.any(AbortSignal),
    ]);
  });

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

  it.each([
    new LibvirtAdapterError('InvalidState', 'The volume a.img exists.'),
    new LibvirtAdapterError('Timeout', undefined, 'host_busy'),
    new LibvirtAdapterError('NotFound', undefined, 'guest_address_unknown'),
    new LibvirtAdapterError(
      'ConnectionLost',
      undefined,
      'guest_rdp_unreachable',
    ),
    new LibvirtAdapterError('ConnectionLost', undefined, 'guest_unreachable'),
    new MachineTuningInputError('empty_change', 'limits', 'Nothing to change.'),
  ])('fails as the adapter did: $message', async (error) => {
    answer.mockReset().mockRejectedValue(error);
    const failure = await remote.ports.machineLifecycle
      .start(machine)
      .catch((cause: unknown) => cause);
    expect(failure).toStrictEqual(error);
    expect(failure).toBeInstanceOf(error.constructor);
  });

  it('keeps an unexpected cause to itself', async () => {
    answer.mockReset().mockRejectedValue(new Error('EACCES /etc/secret'));
    await expect(
      remote.ports.machineLifecycle.start(machine),
    ).rejects.toStrictEqual(new LibvirtAdapterError('Failed'));
  });
});

it('leaves a malformed UUID and a number out of range to the adapter', async () => {
  const host = new InMemoryLibvirt([{ id: 'h1', seed }]).hostView('h1');
  const { machineTuning } = createLocalLibvirt({
    hostId: 'h1',
    socketDir: '/nonexistent',
    consoleSocketDirs: [],
  }).ports;
  const remote = await linked({
    ...host,
    ports: { ...host.ports, machineTuning },
  });
  await expect(
    remote.ports.inventory.getMachine({ hostId: 'h1', uuid: 'not a uuid' }),
  ).rejects.toMatchObject({ kind: 'NotFound' });
  await expect(
    remote.ports.machineTuning.setVcpus(machine, -1.5, 'live'),
  ).rejects.toBeInstanceOf(MachineTuningInputError);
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

  it('starts with the state and a snapshot', async () => {
    open();
    await ended();
    expect(types()).toEqual([
      'host',
      'resynced',
      'machine',
      'network',
      'pool',
      'snapshot',
    ]);
    expect(frames.at(-1)).toEqual({ type: 'snapshot', error: null });
    expect(
      fake.calls.filter(({ call }) => call === 'readHostSnapshot'),
    ).toHaveLength(1);
  });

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
