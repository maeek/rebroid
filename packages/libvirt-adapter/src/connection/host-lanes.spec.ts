import { PassThrough, Readable } from 'node:stream';
import type { LibvirtHostEvent } from '../libvirt-host';
import { createLocalLibvirt } from '../local-libvirt';
import { FakeDaemon, type FakeDaemonMachine } from '../testing/fake-daemon';
import type { PoolStats } from './call-pool';
import { HOST_LANES, MAX_DEDICATED_CLIENTS, type HostLane } from './host-lanes';

const settle = (ms = 0) => jest.advanceTimersByTimeAsync(ms);

/** Lets the calls just sent reach the daemon and come back. */
const answers = async () => {
  for (let turn = 0; turn < 200; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

const setup = async (machines: number, libVersion?: number) => {
  const daemon = new FakeDaemon(machines, libVersion);
  const lanes = new Map<HostLane, PoolStats>();
  const host = createLocalLibvirt({
    hostId: 'h',
    socketDir: '/unused',
    consoleSocketDirs: [],
    transport: daemon.transport,
    metrics: {
      hostState: () => undefined,
      call: () => undefined,
      forget: () => undefined,
      pool: (_hostId, stats, lane) => void lanes.set(lane, stats),
    },
  });
  const events: LibvirtHostEvent[] = [];
  host.subscribe((event) => events.push(event));
  host.start();
  await answers();
  expect(host.state()).toMatchObject({ state: 'connected' });
  const { inventory, machineLifecycle, machineProvisioning, storagePools } =
    host.ports;
  const ref = ({ uuid }: FakeDaemonMachine) => ({ hostId: 'h', uuid });
  return {
    daemon,
    host,
    events,
    ref,
    inventory,
    machineLifecycle,
    machineProvisioning,
    storagePools,
    pool: { hostId: 'h', uuid: daemon.pool.uuid },
    held: (lane: HostLane) => lanes.get(lane)?.inFlight ?? 0,
  };
};

type Setup = Awaited<ReturnType<typeof setup>>;

/** Every kind of call that can wait for the machine. */
const use = ({ inventory, machineLifecycle, ref }: Setup) => ({
  stats: (machine: FakeDaemonMachine) =>
    inventory.getMachineStats(ref(machine)),
  change: (machine: FakeDaemonMachine) =>
    machineLifecycle.shutdown(ref(machine)),
});

const outcome = (call: Promise<unknown>) =>
  call.then(
    () => 'ok',
    (error: { kind?: string; reason?: string }) =>
      error.reason ?? error.kind ?? String(error),
  );

let hosts: Setup[] = [];
const open = async (machines: number, libVersion?: number) => {
  const made = await setup(machines, libVersion);
  hosts.push(made);
  return made;
};

beforeEach(() =>
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'queueMicrotask'],
  }),
);
afterEach(async () => {
  for (const { host, daemon } of hosts) {
    daemon.dropConnections();
    const stopping = host.stop();
    await settle(5_000);
    await stopping;
  }
  hosts = [];
  jest.useRealTimers();
});

it('has room for 17 waiting calls, and never for 5 on one connection', () => {
  const lanes = Object.values(HOST_LANES).filter(
    ({ onePerSubject }) => onePerSubject,
  );
  const waiting = lanes.reduce(
    (sum, { connections, perConnection }) => sum + connections * perConnection,
    MAX_DEDICATED_CLIENTS,
  );
  expect(waiting).toBe(17);
  for (const lane of lanes) expect(lane.perConnection).toBeLessThan(5);
});

describe.each([10_002_000, 12_010_000])(
  'a daemon of version %i with a machine that never answers',
  (libVersion) => {
    it('serves nine other machines within their deadlines', async () => {
      const made = await open(10, libVersion);
      const { daemon, inventory, machineLifecycle, ref } = made;
      const [stuck, ...others] = daemon.machines;
      daemon.hung.add(stuck.uuid);
      const calls = use(made);
      // Several viewers and users at once, all of the machine that hangs.
      const lost = [
        ...Array.from({ length: 5 }, () => outcome(calls.stats(stuck))),
        ...Array.from({ length: 5 }, () => outcome(calls.change(stuck))),
        outcome(machineLifecycle.pause(ref(stuck))),
      ];
      await answers();

      const served = await Promise.all(
        others.flatMap((machine) => [
          outcome(inventory.getMachine(ref(machine))),
          outcome(calls.stats(machine)),
          outcome(calls.change(machine)),
          outcome(machineLifecycle.forceOff(ref(machine))),
        ]),
      );

      expect(served).toEqual(served.map(() => 'ok'));
      expect(daemon.machines.filter(({ running }) => running)).toEqual([stuck]);
      expect(daemon.most.onOneConnection).toBe(1);

      await settle(30_000);
      expect(new Set(await Promise.all(lost))).toEqual(
        new Set(['Timeout', 'host_busy']),
      );
      // The daemon still works on what the callers gave up on.
      expect(made.held('slow')).toBe(1);
      expect(made.held('change')).toBe(1);
      expect(daemon.waiting()).toBe(2);
      await expect(outcome(calls.change(others[0]))).resolves.toBe('ok');
    });

    it('still lists it, and reads its details, while a change of it hangs', async () => {
      const made = await open(2, libVersion);
      const { daemon, inventory, ref } = made;
      const [stuck] = daemon.machines;
      daemon.hung.add(stuck.uuid);
      const change = outcome(use(made).change(stuck));
      await answers();

      const snapshot = inventory.readHostSnapshot('h');
      const detail = inventory.getMachine(ref(stuck));
      await answers();
      await settle(2_000);

      expect((await snapshot).machines).toMatchObject([
        { name: 'vm-0', state: 'running' },
        { name: 'vm-1', state: 'running' },
      ]);
      expect((await snapshot).pools).toHaveLength(1);
      await expect(detail).resolves.toMatchObject({ name: 'vm-0' });
      await settle(30_000);
      await expect(change).resolves.toBe('Timeout');
    });
  },
);

it('forces a machine off while a change of it hangs, which frees the slot', async () => {
  const made = await open(1);
  const { daemon, machineLifecycle, ref } = made;
  const [stuck] = daemon.machines;
  daemon.hung.add(stuck.uuid);
  const change = outcome(use(made).change(stuck));
  await answers();
  expect(made.held('change')).toBe(1);

  await machineLifecycle.forceOff(ref(stuck));

  await expect(change).resolves.toBe('InvalidState');
  await answers();
  expect(made.held('change')).toBe(0);
});

it('removes a machine that is forced off while a change of it hangs', async () => {
  const made = await open(2);
  const { daemon, machineProvisioning, ref } = made;
  const [stuck, other] = daemon.machines;
  daemon.hung.add(stuck.uuid);
  daemon.volumes.set('vm-0.qcow2', Buffer.alloc(0));
  const change = outcome(use(made).change(stuck));
  await answers();

  await expect(
    machineProvisioning.remove(ref(stuck), {
      forceOff: true,
      volumes: [
        { poolUuid: daemon.pool.uuid, volume: 'vm-0.qcow2' },
        { poolUuid: daemon.pool.uuid, volume: 'gone.qcow2' },
      ],
    }),
  ).resolves.toMatchObject({
    deleted: [{ volume: 'vm-0.qcow2' }],
    failed: [{ volume: 'gone.qcow2' }],
  });

  await expect(change).resolves.toBe('InvalidState');
  expect(daemon.machines).toEqual([other]);
  expect(daemon.volumes.size).toBe(0);
});

it('keeps lists, details, events and force-off when machines that hang fill the lanes', async () => {
  const made = await open(12);
  const { daemon, inventory, machineLifecycle, events, ref } = made;
  const { slow, change } = HOST_LANES;
  const slots = Math.max(
    slow.connections * slow.perConnection,
    change.connections * change.perConnection,
  );
  const stuck = daemon.machines.slice(0, slots);
  const [free] = daemon.machines.slice(slots);
  for (const { uuid } of stuck) daemon.hung.add(uuid);
  const calls = use(made);
  const lost = stuck.flatMap((machine) => [
    outcome(calls.stats(machine)),
    outcome(calls.change(machine)),
  ]);
  await answers();
  events.length = 0;

  const snapshot = inventory.readHostSnapshot('h');
  const detail = inventory.getMachine(ref(free));
  daemon.emitStarted(free);
  await answers();
  await settle(2_000);
  expect((await snapshot).machines).toHaveLength(12);
  await expect(detail).resolves.toMatchObject({ name: free.name });
  expect(events).toEqual([
    {
      type: 'change',
      change: {
        hostId: 'h',
        kind: 'machine',
        uuid: free.uuid,
        change: 'started',
      },
    },
  ]);

  const refused = [outcome(calls.stats(free)), outcome(calls.change(free))];
  await settle(30_000);
  await Promise.all(lost);
  await expect(Promise.all(refused)).resolves.toEqual([
    'host_busy',
    'host_busy',
  ]);

  await Promise.all(
    stuck.map((machine) => machineLifecycle.forceOff(ref(machine))),
  );
  await answers();
  expect(made.held('change')).toBe(0);
  expect(made.held('slow')).toBe(0);
  await expect(outcome(calls.stats(free))).resolves.toBe('ok');
  await expect(outcome(calls.change(free))).resolves.toBe('ok');
});

it('never has more than 17 calls waiting, nor 5 on one connection, uploads included', async () => {
  const made = await open(12);
  const { daemon, inventory, machineLifecycle, storagePools, pool, ref } = made;
  for (const { uuid } of daemon.machines) daemon.hung.add(uuid);
  const bodies = Array.from({ length: 3 }, () => new PassThrough());
  const uploads = bodies.map((body, index) =>
    outcome(
      storagePools.uploadVolume(
        pool,
        { name: `${index}.iso`, sizeBytes: 4 },
        body,
      ),
    ),
  );
  await answers();
  const calls = daemon.machines.flatMap((machine) => [
    outcome(inventory.getMachineStats(ref(machine))),
    outcome(machineLifecycle.shutdown(ref(machine))),
    outcome(
      made.host.ports.machineSnapshots.create(ref(machine), { name: 's' }),
    ),
  ]);
  await answers();

  expect(daemon.volumes.size).toBe(MAX_DEDICATED_CLIENTS);
  expect(daemon.waiting()).toBe(12);
  expect(daemon.most.total + MAX_DEDICATED_CLIENTS).toBeLessThanOrEqual(17);
  expect(daemon.most.onOneConnection).toBeLessThan(5);
  for (const body of bodies) body.end('data');
  await answers();
  await settle(600_000);
  // The third one's volume waited for a place on `long`.
  await expect(Promise.all(uploads)).resolves.toEqual([
    'ok',
    'ok',
    'host_busy',
  ]);
  await Promise.all(calls);
});

it('frees the slot when a late reply arrives', async () => {
  const made = await open(2);
  const { daemon } = made;
  const [slowOne] = daemon.machines;
  daemon.hung.add(slowOne.uuid);
  const calls = use(made);
  const first = outcome(calls.stats(slowOne));
  await settle(10_000);
  await expect(first).resolves.toBe('Timeout');
  expect(made.held('slow')).toBe(1);

  daemon.release(slowOne.uuid);
  await answers();

  expect(made.held('slow')).toBe(0);
  await expect(outcome(calls.stats(slowOne))).resolves.toBe('ok');
});

it('frees every slot when the connections close', async () => {
  const made = await open(3);
  const { daemon } = made;
  for (const { uuid } of daemon.machines) daemon.hung.add(uuid);
  const calls = use(made);
  const lost = daemon.machines.flatMap((machine) => [
    outcome(calls.stats(machine)),
    outcome(calls.change(machine)),
  ]);
  await answers();
  expect(made.held('slow')).toBe(3);
  expect(made.held('change')).toBe(3);

  daemon.dropConnections();
  await answers();

  expect(new Set(await Promise.all(lost))).toEqual(new Set(['ConnectionLost']));
  expect(made.held('slow')).toBe(0);
  expect(made.held('change')).toBe(0);
});

describe('an upload', () => {
  const spec = { name: 'a.iso', sizeBytes: 6 };

  it('writes the volume and frees its connection', async () => {
    const { daemon, storagePools, pool } = await open(1);
    const connections = daemon.connections;
    await storagePools.uploadVolume(
      pool,
      spec,
      Readable.from([Buffer.from('abc'), Buffer.from('def')]),
    );
    expect(daemon.volumes.get('a.iso')?.toString()).toBe('abcdef');
    // The lane for storage work stays open.
    expect(daemon.connections).toBe(connections + 1);
  });

  it.each([
    ['too few bytes', () => Readable.from([Buffer.from('abc')])],
    ['too many bytes', () => Readable.from([Buffer.from('abcdefgh')])],
    [
      'a sender that is reset',
      () =>
        Readable.from(
          (async function* () {
            yield Buffer.from('abc');
            throw new Error('reset');
          })(),
        ),
    ],
  ])('with %s leaves no volume', async (_case, body) => {
    const { daemon, storagePools, pool } = await open(1);

    await expect(
      outcome(storagePools.uploadVolume(pool, spec, body())),
    ).resolves.toBe('Failed');

    expect(daemon.calls).toContain('storageVolUpload');
    expect(daemon.volumes.size).toBe(0);
  });

  it('that is cancelled leaves no volume and rejects with the reason', async () => {
    const { daemon, storagePools, pool } = await open(1);
    const leave = new AbortController();
    const body = new PassThrough();
    const upload = outcome(
      storagePools.uploadVolume(pool, spec, body, leave.signal),
    );
    body.write('abc');
    await answers();
    expect(daemon.volumes.size).toBe(1);

    leave.abort(new Error('left'));

    await expect(upload).resolves.toBe('Error: left');
    expect(daemon.volumes.size).toBe(0);
  });
});
