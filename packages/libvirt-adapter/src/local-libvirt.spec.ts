import { it, expect, beforeEach, vi } from 'vitest';
import { createLocalLibvirt } from './local-libvirt';
import { openEventClients } from './testing/fake-event-client';
import { FakeTransport } from './testing/fake-libvirt';

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => vi.useFakeTimers());

it('tells what happens on the host in the order of the contract', async () => {
  const transport = new FakeTransport();
  const clients = openEventClients(transport);
  const host = createLocalLibvirt({
    hostId: 'local',
    socketDir: '/nonexistent',
    consoleSocketDirs: [],
    transport,
  });
  const events: string[] = [];
  host.subscribe((event) =>
    events.push(event.type === 'state' ? event.state.state : event.change.kind),
  );
  await expect(
    host.ports.inventory.listNetworks('local'),
  ).rejects.toMatchObject({ kind: 'HostUnavailable' });

  host.start();
  await settle();
  expect(host.state().state).toBe('connected');
  expect(events.splice(0)).toEqual(['connecting', 'connected', 'resynced']);

  clients.find((client) => client.subscriptions.size > 0)?.drop();
  await settle();
  expect(events.splice(0)).toEqual(['disconnected', 'unreachable']);
  await settle(2_000);
  expect(events.splice(0)).toEqual(['connected', 'resynced']);

  await host.stop();
  expect(events).toEqual(['disconnected', 'disabled']);
  await expect(
    host.ports.inventory.listNetworks('local'),
  ).rejects.toMatchObject({ kind: 'HostUnavailable' });
});
