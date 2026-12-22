import type { MachineBlueprint } from '../contracts/libvirt-machine-provisioning';
import { LibvirtMachineProvisioningService } from './libvirt-machine-provisioning.service';

const poolUuid = '11111111-1111-1111-1111-111111111111';

const blueprint = (disk: MachineBlueprint['disks'][number]) =>
  ({
    name: 'web-01',
    uuid: '22222222-2222-2222-2222-222222222222',
    vcpus: 2,
    memoryMib: 4096,
    disks: [disk],
  }) as MachineBlueprint;

describe('the volume names of a new machine', () => {
  const call = jest.fn(() => Promise.resolve('<domain/>'));
  const service = new LibvirtMachineProvisioningService(
    { call } as unknown as ConstructorParameters<
      typeof LibvirtMachineProvisioningService
    >[0],
    () => ({ state: 'connected' }) as never,
  );
  const preview = (disk: MachineBlueprint['disks'][number]) =>
    service.domainXml('lab-1' as never, blueprint(disk));

  beforeEach(() => call.mockClear());

  it('takes any name for a volume that exists', async () => {
    await preview({ kind: 'existing', poolUuid, volume: 'My Disk.qcow2' });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('refuses a path before it asks the host', async () => {
    await expect(
      preview({ kind: 'existing', poolUuid, volume: '../My Disk.qcow2' }),
    ).rejects.toThrow('A volume name is not valid.');
    expect(call).not.toHaveBeenCalled();
  });

  it('keeps plain names for a volume it creates', async () => {
    await expect(
      preview({
        kind: 'new',
        poolUuid,
        volume: 'My Disk.qcow2',
        sizeBytes: 1024 ** 3,
        format: 'qcow2',
      }),
    ).rejects.toThrow('A volume name is not valid.');
    expect(call).not.toHaveBeenCalled();
  });
});
