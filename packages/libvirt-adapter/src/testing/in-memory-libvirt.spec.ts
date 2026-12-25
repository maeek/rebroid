import { PassThrough, Readable } from 'node:stream';
import { upstreamInitHandshake } from '@rebroid/rfb';
import { createFakeRfbServer } from '@rebroid/rfb/testing';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostId } from '../contracts/libvirt-host';
import { guestUnreachable } from '../guest/guest-sockets';
import { freshHostSeed, InMemoryLibvirt } from './in-memory-libvirt';
import {
  describeConsoleContract,
  type ConsoleContractSpec,
} from './console-contract';
import { defaultFakeConsole, type FakeConsoleConfig } from './fake-console';
import { describeInventoryContract } from './inventory-contract';
import {
  describeInventoryEventsContract,
  type InventoryEventActions,
} from './inventory-events.contract';
import { seedHosts } from './inventory-seed';
import { describeLifecycleContract } from './lifecycle-contract';

// The same suites that run against two libvirt daemons in the integration
// script, bound to the in-memory fake.
describeInventoryContract('the in-memory fake', async () => {
  const hosts = seedHosts(['h1', 'h2']);
  const fake = new InMemoryLibvirt(
    hosts.map((seed) => ({ id: seed.id, seed })),
  );
  return { inventory: fake.inventoryPort, hosts, unknownHostId: 'nope' };
});

describeLifecycleContract('the in-memory fake', async () => {
  const fake = new InMemoryLibvirt([
    { id: 'h1', seed: freshHostSeed('h1') },
    { id: 'h2', seed: freshHostSeed('h2') },
  ]);
  return {
    lifecycle: fake.lifecyclePort,
    inventory: fake.inventoryPort,
    hostId: 'h1',
    unknownHostId: 'nope',
    defineMachine: async (name) => fake.defineMachine('h1', { name }),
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

describeInventoryEventsContract('the in-memory fake', async () => {
  const ids = ['host-a', 'host-b'] as const;
  const fake = new InMemoryLibvirt(
    ids.map((id) => ({ id, seed: freshHostSeed(id) })),
  );
  return {
    events: fake.eventsPort,
    hosts: [
      { hostId: ids[0], actions: actionsFor(fake, ids[0]) },
      { hostId: ids[1], actions: actionsFor(fake, ids[1]) },
    ],
    restart: async (hostId) => fake.restart(hostId),
    close: async () => undefined,
  };
});

describe('InMemoryLibvirt scripting', () => {
  const build = () =>
    new InMemoryLibvirt([
      { id: 'a', seed: freshHostSeed('a') },
      { id: 'b', seed: freshHostSeed('b') },
    ]);

  it('fails reads while a host is dropped and works again once restored', async () => {
    const fake = build();
    fake.drop('a');
    await expect(
      fake.inventoryPort.readHostSnapshot('a'),
    ).rejects.toMatchObject({
      kind: 'HostUnavailable',
    });
    await expect(
      fake.inventoryPort.readHostSnapshot('b'),
    ).resolves.toMatchObject({ machines: [{}] });
    fake.restore('a');
    await expect(
      fake.inventoryPort.readHostSnapshot('a'),
    ).resolves.toMatchObject({ machines: [{}] });
  });

  it('reads host resources whose CPU counters grow, and fails while the host is dropped', async () => {
    const fake = build();
    const first = await fake.inventoryPort.readHostResources('a');
    const second = await fake.inventoryPort.readHostResources('a');
    expect(second.cpu.userNs).toBeGreaterThan(first.cpu.userNs);
    expect(first.memory.totalKib).toBeGreaterThan(0);
    fake.drop('a');
    await expect(
      fake.inventoryPort.readHostResources('a'),
    ).rejects.toMatchObject({ kind: 'HostUnavailable' });
  });

  it('reports a drop, a restore and a stop in the order of the adapter', async () => {
    const fake = build();
    const host = fake.hostView('a');
    const events: string[] = [];
    host.subscribe((event) =>
      events.push(
        event.type === 'state' ? event.state.state : event.change.kind,
      ),
    );
    fake.drop('b');
    fake.drop('a');
    fake.restore('a');
    await host.stop();
    expect(events).toEqual([
      'disconnected',
      'unreachable',
      'connected',
      'resynced',
      'disconnected',
      'disabled',
    ]);
  });

  it('answers Unsupported on a host view for the ports it does not have', async () => {
    const { ports } = build().hostView('a');
    await expect(ports.inventory.listNetworks('a')).resolves.toHaveLength(1);
    await expect(
      ports.machineSnapshots.list({ hostId: 'a', uuid: 'x' }),
    ).rejects.toMatchObject({ kind: 'Unsupported' });
  });

  it('injects a failure the given number of times, for one host or any', async () => {
    const fake = build();
    fake.failNext('readHostSnapshot', new LibvirtAdapterError('Timeout'), {
      hostId: 'a',
      times: 2,
    });
    await expect(
      fake.inventoryPort.readHostSnapshot('b'),
    ).resolves.toMatchObject({ machines: [{}] });
    await expect(
      fake.inventoryPort.readHostSnapshot('a'),
    ).rejects.toMatchObject({
      kind: 'Timeout',
    });
    await expect(
      fake.inventoryPort.readHostSnapshot('a'),
    ).rejects.toMatchObject({
      kind: 'Timeout',
    });
    await expect(
      fake.inventoryPort.readHostSnapshot('a'),
    ).resolves.toMatchObject({ machines: [{}] });
  });

  it('holds a call until released and counts the reads that reached a host', async () => {
    const fake = build();
    const release = fake.hold('listNetworks', 'a');
    let done = false;
    const read = fake.inventoryPort.listNetworks('a').then(() => {
      done = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(done).toBe(false);
    release();
    await read;
    expect(done).toBe(true);
    expect(fake.callCount('listNetworks', 'a')).toBe(1);
  });

  it('refuses a change that does not fit the state, like libvirt does', () => {
    const fake = build();
    const [machine] = freshHostSeed('a').machines;
    expect(() => fake.startMachine('a', machine.uuid)).toThrow(
      LibvirtAdapterError,
    );
  });

  it('removes a transient machine when it stops', async () => {
    const fake = build();
    const seed = freshHostSeed('a');
    seed.machines[0].persistent = false;
    fake.loadSeed(seed);
    const changes: string[] = [];
    fake.eventsPort.subscribe((change) => {
      if ('change' in change) changes.push(change.change);
    });
    fake.forceOffMachine('a', seed.machines[0].uuid);
    expect(changes).toEqual(['stopped', 'undefined']);
    await expect(
      fake.inventoryPort.readHostSnapshot('a'),
    ).resolves.toMatchObject({ machines: [] });
  });

  describe('storage pool lifecycle', () => {
    it('follows a pool through activate, deactivate, autostart and removal, with the events a daemon sends', async () => {
      const fake = build();
      const [pool] = freshHostSeed('a').pools;
      const ref = { hostId: 'a', uuid: pool.uuid };
      const changes: string[] = [];
      fake.eventsPort.subscribe((change) => {
        if ('change' in change) changes.push(change.change);
      });
      const port = fake.storagePoolLifecyclePort;

      await expect(port.activate(ref)).rejects.toMatchObject({
        kind: 'InvalidState',
      });
      await port.setAutostart(ref, true);
      await expect(port.remove(ref)).rejects.toMatchObject({
        kind: 'InvalidState',
      });
      await port.deactivate(ref);
      await expect(port.deactivate(ref)).rejects.toMatchObject({
        kind: 'InvalidState',
      });
      await port.activate(ref);
      await port.deactivate(ref);
      await port.remove(ref);

      expect(changes).toEqual(['stopped', 'started', 'stopped', 'undefined']);
      await expect(port.remove(ref)).rejects.toMatchObject({
        kind: 'NotFound',
      });
      await expect(fake.inventoryPort.listStoragePools('a')).resolves.toEqual(
        [],
      );
    });
  });

  describe('volume deletion', () => {
    it('deletes a volume of an active pool and refuses the rest', async () => {
      const fake = build();
      const [pool] = freshHostSeed('a').pools;
      fake.addVolume('a', pool.uuid, 'one.qcow2', 1024);
      fake.addVolume('a', pool.uuid, 'two.qcow2', 1024);
      const [first, second] = [{ name: 'one.qcow2' }, { name: 'two.qcow2' }];
      const ref = { hostId: 'a', uuid: pool.uuid, name: first.name };
      const port = fake.storagePoolLifecyclePort;

      await port.deleteVolume(ref);
      await expect(port.deleteVolume(ref)).rejects.toMatchObject({
        kind: 'NotFound',
      });
      const names = (await fake.inventoryPort.listVolumes('a', pool.uuid)).map(
        (volume) => volume.name,
      );
      expect(names).not.toContain(first.name);
      await port.deactivate(ref);
      await expect(
        port.deleteVolume({ ...ref, name: second.name }),
      ).rejects.toMatchObject({ kind: 'InvalidState' });
    });
  });

  describe('volume upload', () => {
    const body = (...parts: string[]) =>
      Readable.from(parts.map((part) => Buffer.from(part)));

    it('adds a volume of the uploaded size and refuses a taken name or inactive pool', async () => {
      const fake = build();
      const [pool] = freshHostSeed('a').pools;
      const ref = { hostId: 'a', uuid: pool.uuid };
      const port = fake.storagePoolLifecyclePort;

      await port.uploadVolume(
        ref,
        { name: 'new.qcow2', sizeBytes: 6 },
        body('abc', 'def'),
      );
      const volumes = await fake.inventoryPort.listVolumes('a', pool.uuid);
      expect(
        volumes.find((volume) => volume.name === 'new.qcow2'),
      ).toMatchObject({
        format: 'qcow2',
        capacityBytes: 6,
      });
      await expect(
        port.uploadVolume(ref, { name: 'new.qcow2', sizeBytes: 1 }, body('a')),
      ).rejects.toMatchObject({
        kind: 'InvalidState',
        reason: 'volume_exists',
      });
      await port.deactivate(ref);
      await expect(
        port.uploadVolume(ref, { name: 'other.iso', sizeBytes: 1 }, body('a')),
      ).rejects.toMatchObject({ kind: 'InvalidState' });
    });

    it('leaves no volume behind when the body is the wrong length or the upload aborts', async () => {
      const fake = build();
      const [pool] = freshHostSeed('a').pools;
      const ref = { hostId: 'a', uuid: pool.uuid };
      const port = fake.storagePoolLifecyclePort;
      const before = (await fake.inventoryPort.listVolumes('a', pool.uuid))
        .length;

      await expect(
        port.uploadVolume(
          ref,
          { name: 'short.img', sizeBytes: 9 },
          body('abc'),
        ),
      ).rejects.toMatchObject({ kind: 'Failed' });
      const aborted = new AbortController();
      aborted.abort(new Error('stop'));
      await expect(
        port.uploadVolume(
          ref,
          { name: 'stop.img', sizeBytes: 3 },
          body('abc'),
          aborted.signal,
        ),
      ).rejects.toBeDefined();
      expect(await fake.inventoryPort.listVolumes('a', pool.uuid)).toHaveLength(
        before,
      );
    });
  });

  describe('lifecycle scripting', () => {
    it('accepts a shutdown request a guest ignores and leaves the machine running', async () => {
      const fake = build();
      const [machine] = freshHostSeed('a').machines;
      fake.ignoreShutdownRequests('a', machine.uuid);
      await fake.lifecyclePort.shutdown({ hostId: 'a', uuid: machine.uuid });
      await expect(
        fake.inventoryPort.getMachine({ hostId: 'a', uuid: machine.uuid }),
      ).resolves.toMatchObject({ state: 'running' });
    });

    it('sends the events an action causes, and none for autostart', async () => {
      const fake = build();
      const [machine] = freshHostSeed('a').machines;
      const ref = { hostId: 'a', uuid: machine.uuid };
      const changes: string[] = [];
      fake.eventsPort.subscribe((change) => {
        if ('change' in change) changes.push(change.change);
      });
      await fake.lifecyclePort.pause(ref);
      await fake.lifecyclePort.resume(ref);
      await fake.lifecyclePort.setAutostart(ref, true);
      await fake.lifecyclePort.forceOff(ref);
      await fake.lifecyclePort.start(ref);
      expect(changes).toEqual(['paused', 'resumed', 'stopped', 'started']);
    });

    it('fails a lifecycle call the test names, and holds one until released', async () => {
      const fake = build();
      const [machine] = freshHostSeed('a').machines;
      const ref = { hostId: 'a', uuid: machine.uuid };
      fake.failNext('pause', new LibvirtAdapterError('Timeout'));
      await expect(fake.lifecyclePort.pause(ref)).rejects.toMatchObject({
        kind: 'Timeout',
      });
      const release = fake.hold('reboot', 'a');
      let done = false;
      const reboot = fake.lifecyclePort.reboot(ref).then(() => {
        done = true;
      });
      await new Promise((resolve) => setImmediate(resolve));
      expect(done).toBe(false);
      release();
      await reboot;
      expect(fake.callCount('reboot', 'a')).toBe(1);
    });

    it('removes a transient machine that is shut down', async () => {
      const fake = build();
      const seed = freshHostSeed('a');
      seed.machines[0].persistent = false;
      fake.loadSeed(seed);
      await fake.lifecyclePort.shutdown({
        hostId: 'a',
        uuid: seed.machines[0].uuid,
      });
      await expect(
        fake.inventoryPort.readHostSnapshot('a'),
      ).resolves.toMatchObject({ machines: [] });
    });
  });
});

const consoleOf = (spec: ConsoleContractSpec): FakeConsoleConfig => ({
  ...defaultFakeConsole(),
  ...spec,
  password: spec.password ?? null,
  clipboard: spec.clipboard ?? 'none',
  tablet: spec.tablet ?? false,
});

for (const kind of ['local', 'ssh'] as const) {
  describeConsoleContract(
    `the in-memory fake of a host of kind ${kind}`,
    async () => {
      const fake = new InMemoryLibvirt([{ id: 'h1', kind }]);
      return {
        console: fake.consolePort,
        lifecycle: fake.lifecyclePort,
        hostId: 'h1',
        transport: kind,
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
      };
    },
  );
}

describe('the in-memory fake: console scripting', () => {
  const fixture = () => {
    const fake = new InMemoryLibvirt([{ id: 'h1', kind: 'local' }]);
    const uuid = fake.defineMachine('h1', { name: 'vm' });
    const ref = { hostId: 'h1', uuid };
    fake.configureConsole('h1', uuid, { vnc: 'socket', tablet: true });
    return { fake, uuid, ref };
  };

  it("generates the socket path of a run in libvirt's directory", async () => {
    const { fake, ref } = fixture();
    await fake.lifecyclePort.start(ref);
    const info = await fake.consolePort.getConsoleInfo(ref);
    expect(info.vnc).toMatchObject({
      socket: {
        path: `/var/lib/libvirt/qemu/domain-${info.runId}-vm/vnc.sock`,
      },
    });
  });

  it('keeps the run id through a reboot and pause', async () => {
    const { fake, ref } = fixture();
    await fake.lifecyclePort.start(ref);
    const first = (await fake.consolePort.getConsoleInfo(ref)).runId;
    await fake.lifecyclePort.reboot(ref);
    await fake.lifecyclePort.pause(ref);
    expect((await fake.consolePort.getConsoleInfo(ref)).runId).toBe(first);
  });

  it('reads the agent as connected once a guest opens it', async () => {
    const { fake, uuid, ref } = fixture();
    fake.configureConsole('h1', uuid, { clipboard: 'agent-disconnected' });
    await fake.lifecyclePort.start(ref);
    fake.changeLiveConsole('h1', uuid, { clipboard: 'agent-connected' });
    expect((await fake.consolePort.getConsoleInfo(ref)).clipboard).toEqual({
      state: 'agent-connected',
    });
  });

  it('reports a host below libvirt 8.4 or QEMU 6.1 as too old for the clipboard', async () => {
    const { fake, ref } = fixture();
    fake.setHostVersions('h1', { libvirtVersion: '8.0.0' });
    expect((await fake.consolePort.getConsoleInfo(ref)).clipboard).toEqual({
      state: 'unavailable',
      reason: 'host-too-old',
    });
  });

  it('reports a socket outside the mounts as unreachable and refuses to open it', async () => {
    const { fake, uuid, ref } = fixture();
    fake.configureConsole('h1', uuid, {
      socketPath: '/run/elsewhere/vnc.sock',
    });
    await fake.lifecyclePort.start(ref);
    const info = await fake.consolePort.getConsoleInfo(ref);
    expect(info.vnc).toEqual({
      state: 'unreachable',
      reason: 'outside-mounts',
    });
    await expect(
      fake.consolePort.openVnc(ref, info.runId as number),
    ).rejects.toMatchObject({ kind: 'Unsupported' });
  });

  it('says whether the stream is local or behind an agent', async () => {
    const local = fixture();
    await local.fake.lifecyclePort.start(local.ref);
    const localRun = (await local.fake.consolePort.getConsoleInfo(local.ref))
      .runId as number;
    const opened = await local.fake.consolePort.openVnc(local.ref, localRun);
    expect(opened.transport).toBe('local');
    opened.stream.destroy();

    const fake = new InMemoryLibvirt([{ id: 'r1', kind: 'agent' }]);
    const uuid = fake.defineMachine('r1', { name: 'vm' });
    const ref = { hostId: 'r1', uuid };
    fake.configureConsole('r1', uuid, { vnc: 'socket' });
    await fake.lifecyclePort.start(ref);
    const runId = (await fake.consolePort.getConsoleInfo(ref)).runId as number;
    const remote = await fake.consolePort.openVnc(ref, runId);
    expect(remote.transport).toBe('agent');
    remote.stream.destroy();
  });

  it('hands out a stream past security that a fake RFB server drives', async () => {
    const { fake, ref } = fixture();
    await fake.lifecyclePort.start(ref);
    const runId = (await fake.consolePort.getConsoleInfo(ref)).runId as number;
    const { stream } = await fake.consolePort.openVnc(ref, runId);
    const [peer] = fake.vncPeers;
    expect(peer).toMatchObject({ ref, runId });
    expect(peer.server.authResults).toEqual([]);

    const init = await upstreamInitHandshake(stream, { shared: true });
    expect(init.serverInit.width).toBe(peer.server.width);
    await peer.server.waitForClients();
    expect(peer.server.clientInits).toEqual([true]);
    stream.destroy();
  });

  it('authenticates with the machine password and fails like the adapter when the server disagrees', async () => {
    const { fake, uuid, ref } = fixture();
    fake.configureConsole('h1', uuid, { password: 'right' });
    await fake.lifecyclePort.start(ref);
    const runId = (await fake.consolePort.getConsoleInfo(ref)).runId as number;
    const opened = await fake.consolePort.openVnc(ref, runId);
    expect(opened).not.toHaveProperty('password');
    expect(fake.vncPeers[0].server.authResults).toEqual(['ok']);
    opened.stream.destroy();

    fake.useVncEndpoints(() =>
      createFakeRfbServer({ password: 'different' }).connect(),
    );
    await expect(fake.consolePort.openVnc(ref, runId)).rejects.toMatchObject({
      kind: 'Denied',
    });
    fake.useVncEndpoints(() =>
      createFakeRfbServer({ securityTypes: [19] }).connect(),
    );
    await expect(fake.consolePort.openVnc(ref, runId)).rejects.toMatchObject({
      kind: 'Unsupported',
      reason: 'console_auth_unsupported',
    });
  });

  it('lets a test plug in its own endpoints', async () => {
    const { fake, ref } = fixture();
    const own = createFakeRfbServer().connect();
    fake.useVncEndpoints((request) => {
      expect(request.ref).toEqual(ref);
      return own;
    });
    await fake.lifecyclePort.start(ref);
    const runId = (await fake.consolePort.getConsoleInfo(ref)).runId as number;
    expect((await fake.consolePort.openVnc(ref, runId)).stream).toBe(own);
  });

  it('opens RDP at the best address of the guest, or at the one it is given', async () => {
    const { fake, uuid, ref } = fixture();
    const asked: string[] = [];
    fake.useRdpEndpoints(({ address }) => {
      asked.push(address);
      return new PassThrough();
    });
    await fake.lifecyclePort.start(ref);
    const runId = (await fake.consolePort.getRun(ref))?.runId as number;
    await expect(
      fake.consolePort.openRdp(ref, runId, null),
    ).rejects.toMatchObject({
      kind: 'NotFound',
      reason: 'guest_address_unknown',
    });

    fake.setGuestAddresses('h1', uuid, ['fd00::17', '192.168.122.17']);
    const opened = await fake.consolePort.openRdp(ref, runId, null);
    expect(opened.transport).toBe('local');
    opened.stream.destroy();
    (await fake.consolePort.openRdp(ref, runId, '10.0.0.9')).stream.destroy();
    expect(asked).toEqual(['192.168.122.17', '10.0.0.9']);
    await expect(
      fake.consolePort.openRdp(ref, runId + 1, null),
    ).rejects.toMatchObject({ kind: 'InvalidState' });
  });

  it('opens a port of the guest at the best address found for it', async () => {
    const { fake, uuid, ref } = fixture();
    const asked: string[] = [];
    fake.useGuestEndpoints(({ address, port }) => {
      asked.push(`${address}:${port}`);
      return new PassThrough();
    });
    await fake.lifecyclePort.start(ref);
    const runId = (await fake.consolePort.getRun(ref))?.runId as number;
    fake.setGuestAddresses('h1', uuid, ['168.63.129.16', '192.168.122.17']);
    (await fake.consolePort.openGuest(ref, runId, 5900)).stream.destroy();
    expect(asked).toEqual(['192.168.122.17:5900']);

    fake.useGuestEndpoints(() => {
      throw guestUnreachable();
    });
    await expect(
      fake.consolePort.openGuest(ref, runId, 22),
    ).rejects.toMatchObject({ reason: 'guest_unreachable' });
    fake.useRdpEndpoints(() => {
      throw guestUnreachable();
    });
    await expect(
      fake.consolePort.openRdp(ref, runId, null),
    ).rejects.toMatchObject({ reason: 'guest_rdp_unreachable' });
  });

  it('refuses RDP on an SSH host without counting it as refused VNC', async () => {
    const fake = new InMemoryLibvirt([{ id: 's1', kind: 'ssh' }]);
    const uuid = fake.defineMachine('s1', { name: 'vm' });
    const ref = { hostId: 's1', uuid };
    await fake.lifecyclePort.start(ref);
    const runId = (await fake.consolePort.getRun(ref))?.runId as number;
    fake.refuseConsoleForwarding('s1');
    await expect(
      fake.consolePort.openRdp(ref, runId, '10.0.0.9'),
    ).rejects.toMatchObject({
      kind: 'Denied',
      reason: 'console_forwarding_refused',
    });
    expect(fake.consoleStatus('s1').lastFailure).toBeNull();
  });

  it('fails and holds console calls like the others', async () => {
    const { fake, ref } = fixture();
    fake.failNext('getConsoleInfo', new LibvirtAdapterError('ConnectionLost'));
    await expect(fake.consolePort.getConsoleInfo(ref)).rejects.toMatchObject({
      kind: 'ConnectionLost',
    });
    expect((await fake.consolePort.getConsoleInfo(ref)).ref).toEqual(ref);
    fake.drop('h1');
    await expect(fake.consolePort.getConsoleInfo(ref)).rejects.toMatchObject({
      kind: 'HostUnavailable',
    });
  });
});
