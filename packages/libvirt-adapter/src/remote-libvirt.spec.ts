import { PassThrough, Readable } from 'node:stream';
import {
  AgentLinkError,
  type AgentSession,
  OperationFailedError,
  type WireError,
} from '@rebroid/agent-protocol';
import { LibvirtAdapterError } from './contracts/libvirt-error';
import type { HostSnapshot } from './contracts/libvirt-inventory.port';
import type { LibvirtHost } from './libvirt-host';
import type { InventoryFrame } from './remote/inventory-frames';
import { createRemoteLibvirt } from './remote-libvirt';
import { FakeAgents } from './testing/fake-agents';
import { operationSamples } from './testing/operation-samples';

const { result: machine } = operationSamples.inventory.getMachine;
const [network] = operationSamples.inventory.listNetworks.result;
const [pool] = operationSamples.inventory.listStoragePools.result;
const ref = { hostId: 'h1', uuid: machine.uuid };

const connected: InventoryFrame = {
  type: 'host',
  state: 'connected',
  info: {
    hostname: 'h1.test',
    libvirtVersion: '12.10.0',
    qemuVersion: '9.2.0',
    kvm: true,
  },
};
const end: InventoryFrame = { type: 'snapshot', error: null };
const busy: WireError = {
  type: 'libvirt',
  kind: 'Timeout',
  message: 'It was busy.',
  reason: 'host_busy',
};

/** A session whose answers and feed a test writes. */
const scriptedSession = () => {
  const feeds: {
    frame(frame: unknown): void;
    closed(): void;
    ended: boolean;
  }[] = [];
  const session = {
    version: 'v1',
    address: '127.0.0.1',
    operations: null,
    services: ['libvirt'],
    call: jest.fn<
      ReturnType<AgentSession['call']>,
      Parameters<AgentSession['call']>
    >(),
    openDuplex: jest.fn<
      ReturnType<AgentSession['openDuplex']>,
      Parameters<AgentSession['openDuplex']>
    >(),
    upload: jest.fn<
      ReturnType<AgentSession['upload']>,
      Parameters<AgentSession['upload']>
    >(),
    watch: (
      name: string,
      handlers: Parameters<AgentSession['watch']>[1],
    ): (() => void) => {
      expect(name).toBe('libvirt.inventory.watch');
      const feed = { ...handlers, ended: false };
      feeds.push(feed);
      return () => {
        feed.ended = true;
      };
    },
  } satisfies AgentSession;
  const send = (...frames: unknown[]) => {
    for (const frame of frames) feeds.at(-1)?.frame(frame);
  };
  return { session, feeds, send };
};

const failureOf = (work: Promise<unknown>) =>
  work.then(
    () => {
      throw new Error('It did not fail.');
    },
    (error: unknown) => error,
  );

let agents: FakeAgents;
let host: LibvirtHost;
let events: string[];
/** What each listener call of `resynced` got from `readHostSnapshot`. */
let snapshots: Promise<HostSnapshot>[];
let { session, feeds, send } = scriptedSession();

const heard = () => events.splice(0);
const reasonOf = () => {
  const state = host.state();
  return 'reason' in state ? state.reason?.code : undefined;
};

beforeEach(() => {
  jest.useFakeTimers();
  ({ session, feeds, send } = scriptedSession());
  agents = new FakeAgents();
  host = createRemoteLibvirt({ hostId: 'h1', agents });
  events = [];
  snapshots = [];
  host.subscribe((event) => {
    if (event.type === 'state') {
      events.push(event.state.state);
      return;
    }
    const { change } = event;
    events.push(
      'uuid' in change ? `${change.kind} ${change.change}` : change.kind,
    );
    if (change.kind === 'resynced') {
      const snapshot = host.ports.inventory.readHostSnapshot('h1');
      snapshot.catch(() => undefined);
      snapshots.push(snapshot);
    }
  });
});

afterEach(async () => {
  await host.stop();
  jest.useRealTimers();
});

const connect = () => {
  host.start();
  agents.connect(session);
  send(connected, { type: 'resynced' }, end);
  events = [];
  snapshots = [];
};

describe('the state of the host', () => {
  it('is disabled and refuses calls until it is started', async () => {
    expect(host.state()).toEqual({ state: 'disabled' });
    expect(agents.accepted).toBeNull();
    await expect(host.ports.inventory.listNetworks('h1')).rejects.toMatchObject(
      { kind: 'HostUnavailable' },
    );
  });

  it.each([
    ['not-enrolled', 'not-enrolled', undefined],
    ['connecting', 'connecting', undefined],
    ['disconnected', 'unreachable', 'agent-disconnected'],
    ['incompatible', 'unsupported', 'agent-incompatible'],
    ['link-unavailable', 'unreachable', 'agent-link-unavailable'],
  ] as const)('with an agent that is %s is %s', async (status, state, code) => {
    host.start();
    agents.tell({ status });
    expect(host.state()).toMatchObject({ state });
    expect(reasonOf()).toBe(code);
    await expect(host.ports.machineLifecycle.start(ref)).rejects.toMatchObject({
      kind: 'HostUnavailable',
    });
    expect(session.call).not.toHaveBeenCalled();
  });

  it('is what the agent says of the daemon', () => {
    host.start();
    agents.connect(session);
    send(
      { type: 'host', state: 'connecting' },
      {
        type: 'host',
        state: 'unsupported',
        reason: {
          code: 'version-unsupported',
          message: 'libvirt\n7.0 is old.',
        },
      },
    );
    expect(host.state()).toMatchObject({
      state: 'unsupported',
      reason: { code: 'version-unsupported', message: 'libvirt 7.0 is old.' },
    });
    send(connected);
    expect(host.state()).toMatchObject({
      state: 'connected',
      info: { hostname: 'h1.test' },
    });
    expect(heard()).toEqual(['connecting', 'unsupported', 'connected']);
  });

  it('is told in the order of the contract', async () => {
    host.start();
    expect(agents.accepted).toBe('h1');
    agents.connect(session);
    send(connected, { type: 'resynced' });
    expect(heard()).toEqual(['connecting', 'connected', 'resynced']);

    send({ type: 'host', state: 'unreachable' });
    expect(heard()).toEqual(['disconnected', 'unreachable']);
    send(connected, { type: 'resynced' });
    expect(heard()).toEqual(['connected', 'resynced']);

    agents.tell({ status: 'disconnected' });
    expect(feeds[0].ended).toBe(true);
    expect(heard()).toEqual(['disconnected', 'unreachable']);

    const next = scriptedSession();
    agents.connect(next.session);
    next.send(connected, { type: 'resynced' });
    expect(heard()).toEqual(['connected', 'resynced']);

    await host.stop();
    expect(agents.accepted).toBeNull();
    expect(next.feeds[0].ended).toBe(true);
    expect(heard()).toEqual(['disconnected', 'disabled']);

    host.start();
    expect(host.state().state).toBe('connecting');
    expect(agents.accepted).toBe('h1');
  });

  it('keeps the feed when a second agent was refused', () => {
    connect();
    agents.tell({
      status: 'connected',
      session,
      duplicate: { at: new Date(), address: '10.0.0.9' },
    });
    expect(feeds).toHaveLength(1);
    expect(heard()).toEqual([]);
  });

  it('stays disabled when a listener stops it on a loss', () => {
    connect();
    host.subscribe((event) => {
      if (event.type === 'change' && event.change.kind === 'disconnected') {
        void host.stop();
      }
    });
    feeds[0].closed();
    expect(host.state()).toEqual({ state: 'disabled' });
    jest.advanceTimersByTime(60_000);
    expect(feeds).toHaveLength(1);
  });

  it('goes on when a listener throws', () => {
    host.subscribe(() => {
      throw new Error('broken');
    });
    connect();
    expect(host.state().state).toBe('connected');
  });
});

describe('the feed', () => {
  it('delivers the snapshot it sends to who asks for one on resynced', async () => {
    host.start();
    agents.connect(session);
    const foreign = { ...machine, hostId: 'h2' };
    send(
      connected,
      { type: 'resynced' },
      { type: 'pool', pool },
      { type: 'machine', machine: foreign },
      { type: 'news' },
      { type: 'network', network },
      end,
    );
    await expect(snapshots[0]).resolves.toEqual({
      machines: [machine],
      networks: [network],
      pools: [pool],
    });
    expect(session.call).not.toHaveBeenCalled();
  });

  it('asks the agent for a snapshot at any other time', async () => {
    connect();
    const snapshot = { machines: [], networks: [network], pools: [] };
    session.call.mockResolvedValue({ result: snapshot, offsetMs: 0 });
    await expect(host.ports.inventory.readHostSnapshot('h1')).resolves.toEqual(
      snapshot,
    );
    expect(session.call.mock.calls[0][0]).toBe(
      'libvirt.inventory.readHostSnapshot',
    );
  });

  it('passes on a change that comes between the parts of a snapshot', () => {
    host.start();
    agents.connect(session);
    const changes: unknown[] = [];
    host.subscribe((event) => {
      if (event.type === 'change') changes.push(event.change);
    });
    const { uuid } = machine;
    send(
      connected,
      { type: 'resynced' },
      { type: 'machine', machine },
      { type: 'change', kind: 'machine', uuid, change: 'stopped' },
      { type: 'network', network },
      end,
    );
    expect(changes).toEqual([
      { hostId: 'h1', kind: 'resynced' },
      { hostId: 'h1', kind: 'machine', uuid, change: 'stopped' },
    ]);
  });

  describe('rejects a snapshot that is still coming', () => {
    beforeEach(() => {
      host.start();
      agents.connect(session);
      send(connected, { type: 'resynced' }, { type: 'machine', machine });
    });

    it('with the error of its end', async () => {
      send({ type: 'snapshot', error: busy });
      await expect(snapshots[0]).rejects.toStrictEqual(
        new LibvirtAdapterError('Timeout', 'It was busy.', 'host_busy'),
      );
    });

    it('when the host resyncs again, and delivers the next one', async () => {
      send({ type: 'resynced' }, { type: 'network', network }, end);
      await expect(snapshots[0]).rejects.toMatchObject({
        kind: 'ConnectionLost',
      });
      await expect(snapshots[1]).resolves.toEqual({
        machines: [],
        networks: [network],
        pools: [],
      });
    });

    it('when the link is lost', async () => {
      agents.tell({ status: 'disconnected' });
      await expect(snapshots[0]).rejects.toMatchObject({
        kind: 'ConnectionLost',
      });
    });

    it('when the feed ends', async () => {
      feeds[0].closed();
      await expect(snapshots[0]).rejects.toMatchObject({
        kind: 'ConnectionLost',
      });
    });

    it('when its end takes longer than a call may', async () => {
      await jest.advanceTimersByTimeAsync(30_000);
      await expect(snapshots[0]).rejects.toMatchObject({ kind: 'Timeout' });
    });
  });

  it('gives up waiting for a snapshot when the caller does', async () => {
    host.start();
    agents.connect(session);
    const caller = new AbortController();
    let snapshot: Promise<unknown> | undefined;
    host.subscribe((event) => {
      if (event.type === 'change' && event.change.kind === 'resynced') {
        snapshot = host.ports.inventory.readHostSnapshot('h1', caller.signal);
      }
    });
    send(connected, { type: 'resynced' });
    const reason = new Error('left');
    caller.abort(reason);
    await expect(snapshot).rejects.toBe(reason);
  });

  it.each([
    undefined,
    'text',
    { type: 'machine', machine: { ...machine, name: 1 } },
    { type: 'change', kind: 'machine', uuid: machine.uuid, change: 'eaten' },
  ])('ends with a line of a wrong form: %j', (line) => {
    connect();
    send(line);
    expect(feeds[0].ended).toBe(true);
    expect(heard()).toEqual(['disconnected', 'unreachable']);
    expect(reasonOf()).toBe('protocol-error');
    send(connected);
    expect(heard()).toEqual([]);
  });

  it('is opened again after 1, 2, 4 ... 30 s, and after 1 s once it lasted', async () => {
    connect();
    for (const seconds of [1, 2, 4, 8, 16, 30, 30]) {
      const opened = feeds.length;
      feeds.at(-1)?.closed();
      expect(host.state().state).toBe('unreachable');
      await jest.advanceTimersByTimeAsync(seconds * 1_000 - 1);
      expect(feeds).toHaveLength(opened);
      await jest.advanceTimersByTimeAsync(1);
      expect(feeds).toHaveLength(opened + 1);
    }
    send(connected);
    await jest.advanceTimersByTimeAsync(30_000);
    const opened = feeds.length;
    feeds.at(-1)?.closed();
    await jest.advanceTimersByTimeAsync(1_000);
    expect(feeds).toHaveLength(opened + 1);
  });

  it('is not opened again after the link was lost or the host stopped', async () => {
    connect();
    feeds[0].closed();
    agents.tell({ status: 'disconnected' });
    await jest.advanceTimersByTimeAsync(60_000);
    expect(feeds).toHaveLength(1);

    agents.connect(session);
    feeds[1].closed();
    await host.stop();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(feeds).toHaveLength(2);
  });
});

describe('a call', () => {
  beforeEach(() => connect());

  it.each([
    ['not-connected', 'HostUnavailable', 'HostUnavailable'],
    ['lost', 'ConnectionLost', 'ConnectionLost'],
    ['timeout', 'Timeout', 'Timeout'],
    ['rejected', 'Failed', 'Failed'],
    ['unusable', 'Failed', 'ConnectionLost'],
  ] as const)(
    'over a link that is %s fails with %s, a change with %s',
    async (kind, read, change) => {
      session.call.mockRejectedValue(new AgentLinkError(kind));
      session.upload.mockRejectedValue(new AgentLinkError(kind));
      session.openDuplex.mockRejectedValue(new AgentLinkError(kind));
      const { inventory, machineLifecycle, storagePools, console } = host.ports;
      expect(await failureOf(inventory.getMachine(ref))).toStrictEqual(
        new LibvirtAdapterError(read),
      );
      expect(await failureOf(console.openVnc(ref, 1))).toStrictEqual(
        new LibvirtAdapterError(read),
      );
      expect(await failureOf(console.openRdp(ref, 1, null))).toStrictEqual(
        new LibvirtAdapterError(read),
      );
      expect(await failureOf(machineLifecycle.start(ref))).toStrictEqual(
        new LibvirtAdapterError(change),
      );
      expect(
        await failureOf(
          storagePools.uploadVolume(
            ref,
            { name: 'a', sizeBytes: 1 },
            new PassThrough(),
          ),
        ),
      ).toStrictEqual(new LibvirtAdapterError(change));
    },
  );

  it('says that the agent is too old for an operation it does not know', async () => {
    const unknown = new AgentLinkError('unsupported');
    session.call.mockRejectedValue(unknown);
    session.openDuplex.mockRejectedValue(unknown);
    const { console, machineLifecycle } = host.ports;
    for (const attempt of [
      console.openGuest(ref, 1, 22),
      console.openRdp(ref, 1, null),
      machineLifecycle.start(ref),
    ]) {
      expect(await failureOf(attempt)).toStrictEqual(
        new LibvirtAdapterError('Unsupported', undefined, 'agent_outdated'),
      );
    }
  });

  it('does not take a result of a wrong form', async () => {
    session.call.mockResolvedValue({ result: { uuid: 1 }, offsetMs: 0 });
    await expect(host.ports.inventory.getMachine(ref)).rejects.toMatchObject({
      kind: 'Failed',
    });
    await expect(
      host.ports.machineSnapshots.create(ref, { name: 'a' }),
    ).rejects.toMatchObject({ kind: 'ConnectionLost' });
  });

  it('takes the host from the certificate, not from the result', async () => {
    const elsewhere = { ...machine, hostId: 'h2' };
    session.call.mockResolvedValue({ result: elsewhere, offsetMs: 0 });
    await expect(host.ports.inventory.getMachine(ref)).resolves.toEqual(
      machine,
    );
    const { result: info } = operationSamples.console.getConsoleInfo;
    session.call.mockResolvedValue({
      result: { ...info, ref: { ...ref, hostId: 'h2' } },
      offsetMs: 0,
    });
    await expect(host.ports.console.getConsoleInfo(ref)).resolves.toEqual(info);
  });

  it('waits as long as its operation may take', async () => {
    session.call.mockResolvedValue({ result: undefined, offsetMs: 0 });
    const { signal } = new AbortController();
    await host.ports.machineSnapshots.revert(ref, 'before', signal);
    expect(session.call).toHaveBeenCalledWith(
      'libvirt.machineSnapshots.revert',
      [ref, 'before'],
      { deadlineMs: 660_000, signal },
    );
  });

  it('fails with the reason of the caller that left', async () => {
    const caller = new AbortController();
    session.call.mockImplementation(async () => {
      caller.abort(new Error('left'));
      throw new AgentLinkError('lost');
    });
    const { inventory } = host.ports;
    await expect(inventory.getMachine(ref, caller.signal)).rejects.toThrow(
      'left',
    );
    session.call.mockClear();
    await expect(inventory.getMachine(ref, caller.signal)).rejects.toThrow(
      'left',
    );
    expect(session.call).not.toHaveBeenCalled();
  });

  it('fails with the error of the body it uploads', async () => {
    const error = new Error('The browser went away.');
    session.upload.mockRejectedValue(error);
    await expect(
      host.ports.storagePools.uploadVolume(
        ref,
        { name: 'a', sizeBytes: 1 },
        Readable.from([]),
      ),
    ).rejects.toBe(error);
  });

  it.each([
    [
      { type: 'libvirt', kind: 'Exploded', message: 'It did.', reason: null },
      new LibvirtAdapterError('Failed', 'It did.'),
    ],
    [
      { type: 'libvirt', kind: 'Denied', message: '', reason: 'new_reason' },
      new LibvirtAdapterError('Denied'),
    ],
    [
      { type: 'other', message: 'unheard of' },
      new LibvirtAdapterError('Failed'),
    ],
    [
      { type: 'tuning-input', code: 'new_code', field: 'x', message: 'no' },
      new LibvirtAdapterError('Failed'),
    ],
    [
      {
        type: 'libvirt',
        kind: 'Failed',
        message: `a\u0000\r\nb${'c'.repeat(400)}`,
        reason: null,
      },
      new LibvirtAdapterError('Failed', `a b${'c'.repeat(297)}`),
    ],
  ])('reads the failure %j', async (wire, expected) => {
    session.call.mockRejectedValue(new OperationFailedError(wire as WireError));
    expect(await failureOf(host.ports.inventory.getMachine(ref))).toStrictEqual(
      expected,
    );
  });
});
