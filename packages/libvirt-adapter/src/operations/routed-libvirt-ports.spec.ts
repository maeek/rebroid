import { describe, it, expect } from 'vitest';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { freshHostSeed, InMemoryLibvirt } from '../testing/in-memory-libvirt';
import { libvirtOperations } from './libvirt-operations';
import { routedLibvirtPorts } from './routed-libvirt-ports';

describe('routedLibvirtPorts', () => {
  const fake = new InMemoryLibvirt([
    { id: 'a', seed: freshHostSeed('a') },
    { id: 'b' },
  ]);
  const ports = routedLibvirtPorts((hostId) => {
    if (hostId === 'gone') throw new LibvirtAdapterError('NotFound');
    return fake.hostView(hostId).ports;
  });

  it('sends a call to the host its first argument names', async () => {
    const { machines } = await ports.inventory.readHostSnapshot('a');
    expect(machines).toHaveLength(1);
    const { uuid } = machines[0];
    await expect(
      ports.inventory.getMachine({ hostId: 'a', uuid }),
    ).resolves.toMatchObject({ uuid });
    await expect(
      ports.inventory.getMachine({ hostId: 'b', uuid }),
    ).rejects.toMatchObject({ kind: 'NotFound' });
  });

  it('hands every argument on, the signal included', async () => {
    const reason = new Error('left');
    await expect(
      ports.inventory.listNetworks('a', AbortSignal.abort(reason)),
    ).rejects.toBe(reason);
  });

  it('rejects, and does not throw, when the host cannot be resolved', async () => {
    const call = ports.machineLifecycle.start({ hostId: 'gone', uuid: 'x' });
    await expect(call).rejects.toMatchObject({ kind: 'NotFound' });
  });

  it('has every operation of the table', () => {
    for (const [port, methods] of Object.entries(libvirtOperations)) {
      expect(Object.keys(ports[port as keyof typeof ports])).toEqual(
        Object.keys(methods),
      );
    }
  });
});
