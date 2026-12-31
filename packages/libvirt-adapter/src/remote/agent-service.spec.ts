import { describe, it, expect, beforeAll, vi } from 'vitest';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { LibvirtHost } from '../libvirt-host';
import { buildPorts } from '../operations/port-methods';
import { createRemoteLibvirt } from '../remote-libvirt';
import { FakeAgents, sessionOver } from '../testing/fake-agents';
import { freshHostSeed, InMemoryLibvirt } from '../testing/in-memory-libvirt';
import { until } from '../testing/until';
import { libvirtAgentService } from './agent-service';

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
