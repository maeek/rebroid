import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ErrorNumber } from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type { HostCallFunction } from '../connection/host-call';
import type { MachineBlueprint } from '../contracts/libvirt-machine-provisioning';
import { imageClient, qcow2Header } from '../testing/fake-images';
import { callOn, libvirtError } from '../testing/fake-libvirt';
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
  const call = vi.fn(() => Promise.resolve('<domain/>'));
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

describe('the disks a new machine reuses', () => {
  const unsafe = { kind: 'Unsupported', reason: 'disk_image_unsafe' };
  const from = { poolUuid, volume: 'guest.img' };
  const existing = { kind: 'existing' as const, ...from };
  const clone = (mode: 'copy' | 'linked') => ({
    kind: 'clone' as const,
    poolUuid,
    volume: 'web-01.qcow2',
    from,
    mode,
    sizeBytes: null,
  });

  const setup = (format: string, backing = '') => {
    const client = Object.assign(
      imageClient({
        '/images/guest.img': { format, content: qcow2Header({ backing }) },
        '/images/base.qcow2': { format: 'qcow2', content: qcow2Header() },
        '/images/installer.iso': {
          format: 'qcow2',
          content: qcow2Header({ backing: '/etc/shadow' }),
        },
      }),
      {
        connectGetCapabilities: async () => ({
          capabilities:
            '<capabilities><host><cpu><arch>x86_64</arch></cpu></host></capabilities>',
        }),
        connectGetDomainCapabilities: async () => ({
          capabilities: '<domainCapabilities/>',
        }),
        nodeGetInfo: async () => ({ cpus: 4, memory: 1024n }),
        domainLookupByName: async () => {
          throw libvirtError(ErrorNumber.ERR_NO_DOMAIN);
        },
        domainDefineXmlFlags: vi.fn(async (_args: { xml: string }) => ({
          dom: { uuid: Buffer.alloc(16, 0x22) },
        })),
        storageVolCreateXml: vi.fn(async () => ({ vol: {} })),
        storageVolCreateXmlFrom: vi.fn(async () => ({ vol: {} })),
      },
    );
    const call = async (_options: unknown, fn: HostCallFunction<unknown>) => {
      try {
        return await callOn(client, fn);
      } catch (error) {
        throw mapLibvirtError(error);
      }
    };
    const service = new LibvirtMachineProvisioningService(
      { call } as never,
      () =>
        ({
          state: 'connected',
          info: { kvm: true, libvirtVersion: '10.2.0', qemuVersion: '8.2.0' },
        }) as never,
    );
    const create = (
      disk: MachineBlueprint['disks'][number],
      cdrom: MachineBlueprint['cdrom'] = null,
    ) =>
      service.create(
        'lab-1',
        {
          ...blueprint(disk),
          osId: null,
          firmware: 'bios',
          tpm: false,
          cpuMode: 'host-model',
          clock: 'utc',
          hyperv: false,
          diskBus: 'virtio',
          cdrom,
          network: null,
          nicModel: 'virtio',
          video: 'virtio',
          sound: false,
          guestAgent: false,
        },
        null,
      );
    return { client, create };
  };

  it.each([existing, clone('copy'), clone('linked')])(
    'refuses $kind $mode of an image that names a file of the host',
    async (disk) => {
      const { client, create } = setup('qcow2', '/etc/shadow');
      await expect(create(disk)).rejects.toMatchObject(unsafe);
      expect(client.storageVolCreateXml).not.toHaveBeenCalled();
      expect(client.storageVolCreateXmlFrom).not.toHaveBeenCalled();
      expect(client.domainDefineXmlFlags).not.toHaveBeenCalled();
    },
  );

  it('uses and copies an image whose backing file is in a pool', async () => {
    const { client, create } = setup('qcow2', '/images/base.qcow2');
    await create(existing);
    await create(clone('copy'));
    expect(client.storageVolCreateXmlFrom).toHaveBeenCalledTimes(1);
    const [{ xml }] = client.domainDefineXmlFlags.mock.calls[0];
    expect(xml).toMatch(
      /type="qcow2"[^>]*\/><source pool="images" volume="guest.img"/,
    );
  });

  it('keeps a raw disk raw, and reads an installation image as raw', async () => {
    const { client, create } = setup('raw', '/etc/shadow');
    await create(existing, { poolUuid, volume: 'installer.iso' });
    expect(client.storageVolDownload).not.toHaveBeenCalled();
    const [{ xml }] = client.domainDefineXmlFlags.mock.calls[0];
    expect(xml).toMatch(
      /type="raw"[^>]*\/><source pool="images" volume="guest.img"/,
    );
  });
});
