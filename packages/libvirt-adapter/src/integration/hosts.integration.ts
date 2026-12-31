// Adapter integration suite: a host's connection against a real libvirtd in a
// container (test:///default over TCP). Run it with
// `pnpm test:libvirt-adapter`; it is not part of `pnpm test`.
import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { LibvirtClient } from '@rebroid/libvirt-rpc';
import { LibvirtHostConnection } from '../connection/host-connection';
import { HostConnectionHooks } from '../connection/host-connection-hooks';
import { noHostMetrics } from '../connection/host-metrics';
import type { HostTransport } from '../connection/host-transport';
import { TcpTestTransport } from '../testing/tcp-test-transport';
import { startTestDaemon, type TestDaemon } from '../testing/test-daemon';
import { createTestHosts } from '../testing/test-hosts';
import { until } from '../testing/until';

const HOST = 'local';

describe('a libvirt host against a libvirtd container', () => {
  let daemon: TestDaemon;
  const stops: (() => Promise<void>)[] = [];

  beforeAll(async () => {
    daemon = await startTestDaemon();
  });

  afterEach(async () => {
    for (const stop of stops.splice(0)) await stop();
  });

  afterAll(async () => {
    await daemon?.stop();
  });

  const setup = (transport: HostTransport = daemon.transport()) => {
    const hosts = createTestHosts(new Map([[HOST, transport]]));
    stops.push(() => hosts.stop());
    const host = hosts.host(HOST);
    return { host, connected: () => hosts.connected(HOST) };
  };

  it('connects and reads the host details', async () => {
    const { host, connected } = setup();
    host.start();
    await connected();
    expect(host.state()).toMatchObject({
      state: 'connected',
      info: {
        hostname: expect.stringMatching(/./),
        libvirtVersion: '12.10.0',
        kvm: false,
      },
    });
  });

  it('reads through the pool and maps a missing machine to NotFound', async () => {
    const { host, connected } = setup();
    host.start();
    await connected();
    const { machines } = await host.ports.inventory.readHostSnapshot(HOST);
    expect(machines.map(({ name }) => name)).toEqual(['test']);
    await expect(
      host.ports.inventory.getMachine({ hostId: HOST, uuid: randomUUID() }),
    ).rejects.toMatchObject({
      kind: 'NotFound',
      message: expect.not.stringContaining('uuid'),
    });
  });

  it('spreads fast reads over two connections, up to 32 on each, and finishes them all', async () => {
    const connection = new LibvirtHostConnection(HOST, {
      transport: daemon.transport(),
      hooks: new HostConnectionHooks(),
      metrics: noHostMetrics,
    });
    stops.push(() => connection.stop());
    connection.start();
    await until(
      'the host to connect',
      () => connection.state.state === 'connected',
    );
    const running = new Map<LibvirtClient, number>();
    let peak = 0;
    const results = await Promise.all(
      Array.from({ length: 200 }, () =>
        connection.call(
          { procedure: 'connectGetHostname', lane: 'read' },
          async (client, signal) => {
            const calls = (running.get(client) ?? 0) + 1;
            running.set(client, calls);
            peak = Math.max(peak, calls);
            try {
              return await client.connectGetHostname({ signal });
            } finally {
              running.set(client, (running.get(client) ?? 0) - 1);
            }
          },
        ),
      ),
    );
    expect(results).toHaveLength(200);
    expect(running.size).toBe(2);
    expect(peak).toBe(32);
  });

  it('refuses calls while it is stopped, and connects again when it is started', async () => {
    const { host, connected } = setup();
    host.start();
    await connected();
    await host.stop();
    expect(host.state()).toEqual({ state: 'disabled' });
    await expect(host.ports.inventory.listNetworks(HOST)).rejects.toMatchObject(
      { kind: 'HostUnavailable' },
    );

    host.start();
    await connected();
  });

  it('reconnects by itself after the daemon restarts, and reports it in order', async () => {
    const { host, connected } = setup();
    const events: string[] = [];
    host.subscribe((event) =>
      events.push(
        event.type === 'state' ? event.state.state : event.change.kind,
      ),
    );
    host.start();
    await connected();
    await daemon.restart();
    await until('the host to notice the restart', () =>
      events.includes('unreachable'),
    );
    await connected();
    expect(events).toEqual([
      'connecting',
      'connected',
      'resynced',
      'disconnected',
      'unreachable',
      'connected',
      'resynced',
    ]);
    await expect(
      host.ports.inventory.listNetworks(HOST),
    ).resolves.not.toHaveLength(0);
  }, 120_000);

  it('puts a host below the version floor into unsupported and never uses it', async () => {
    // The test driver reports its own version as the hypervisor's, far below QEMU 6.2.
    const { host } = setup(
      new TcpTestTransport(
        { host: '127.0.0.1', port: daemon.port },
        'test:///default',
        { libvirt: 8_000_000, hypervisor: 6_002_000 },
      ),
    );
    host.start();
    await until(
      'the host to be unsupported',
      () => host.state().state === 'unsupported',
    );
    expect(host.state()).toMatchObject({
      reason: { code: 'version-unsupported' },
    });
    await expect(host.ports.inventory.listNetworks(HOST)).rejects.toMatchObject(
      { kind: 'HostUnavailable' },
    );
  });

  it('is unreachable while the daemon is down and recovers when it comes back', async () => {
    const { host, connected } = setup();
    host.start();
    await connected();
    await daemon.pause();
    await until(
      'the host to be unreachable',
      () => host.state().state === 'unreachable',
    );
    expect(host.state()).toMatchObject({
      reason: { code: expect.any(String) },
    });
    await daemon.resume();
    await connected();
  }, 120_000);
});
