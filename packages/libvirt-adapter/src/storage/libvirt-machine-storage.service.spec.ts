import {
  DomainBlockCommitFlags,
  DomainBlockJobAbortFlags,
  DomainBlockJobType,
  DomainBlockResizeFlags,
  DomainCheckpointCreateFlags,
  DomainCheckpointDeleteFlags,
  DomainCheckpointXMLFlags,
  DomainGetJobStatsFlags,
  DomainJobOperation,
  DomainJobType,
  DomainModificationImpact,
  ErrorNumber,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type { HostCallFunction } from '../connection/host-call';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { domainHandle } from '../inventory/handles';
import { parseUuid } from '../inventory/uuid';
import { callOn, libvirtError } from '../testing/fake-libvirt';
import {
  attribute,
  childElements,
  firstChild,
  parseXml,
} from '../xml/xml-document';
import { LibvirtMachineStorageService } from './libvirt-machine-storage.service';

const UUID = '11111111-2222-4333-8444-555555555555';
const ref = { hostId: 'h1', uuid: UUID };
const GIB = 1024n ** 3n;

const domainXml = `<domain type='kvm' id='4'>
  <name>vm</name>
  <devices>
    <disk type='file' device='disk'>
      <driver name='qemu' type='qcow2'/>
      <source file='/images/vm.qcow2' index='2'/>
      <backingStore type='file' index='1'>
        <format type='qcow2'/>
        <source file='/images/base.qcow2'/>
        <backingStore/>
      </backingStore>
      <target dev='vda' bus='virtio'/>
    </disk>
    <disk type='file' device='cdrom'><target dev='sda' bus='sata'/><readonly/></disk>
  </devices>
</domain>`;

const checkpointXml = (name: string, seconds: number, parent?: string) =>
  `<domaincheckpoint><name>${name}</name>${
    parent ? `<parent><name>${parent}</name></parent>` : ''
  }<creationTime>${seconds}</creationTime><disks><disk name='vda' checkpoint='bitmap' bitmap='${name}'/></disks></domaincheckpoint>`;

const rejects = async (
  promise: Promise<unknown>,
  kind: LibvirtAdapterError['kind'],
  message?: string,
) => {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(LibvirtAdapterError);
  expect((error as LibvirtAdapterError).kind).toBe(kind);
  if (message) expect((error as LibvirtAdapterError).message).toBe(message);
};

describe('LibvirtMachineStorageService', () => {
  let dom: NonnullDomain;
  let jobFound = 1;
  const client = {
    domainLookupByUuid: jest.fn(async () => ({ dom })),
    domainGetXmlDesc: jest.fn(async () => ({ xml: domainXml })),
    domainGetBlockInfo: jest.fn(async () => ({
      capacity: 20n * GIB,
      allocation: 3n * GIB,
      physical: 4n * GIB,
    })),
    domainGetBlockJobInfo: jest.fn(async () => ({
      found: jobFound,
      type: DomainBlockJobType.ACTIVE_COMMIT,
      bandwidth: 0n,
      cur: 10n,
      end: 20n,
    })),
    domainBlockResize: jest.fn(async () => undefined),
    domainIsPersistent: jest.fn(async () => ({ persistent: 1 })),
    domainUpdateDeviceFlags: jest.fn(
      async (_request: { xml: string; flags: number }) => undefined,
    ),
    domainAttachDeviceFlags: jest.fn(
      async (_request: { xml: string; flags: number }) => undefined,
    ),
    storagePoolLookupByUuid: jest.fn(async () => ({
      pool: { name: 'iso', uuid: new Uint8Array(16) },
    })),
    storageVolLookupByName: jest.fn(async () => ({
      vol: { pool: 'iso', name: 'virtio-win.iso', key: '/iso/virtio-win.iso' },
    })),
    domainBlockPull: jest.fn(async () => undefined),
    domainBlockRebase: jest.fn(async () => undefined),
    domainBlockCommit: jest.fn(async () => undefined),
    domainBlockCopy: jest.fn(async () => undefined),
    domainBlockJobAbort: jest.fn(async () => undefined),
    domainBlockJobSetSpeed: jest.fn(async () => undefined),
    domainGetJobStats: jest.fn(async () => ({
      type: DomainJobType.UNBOUNDED,
      params: [
        {
          field: 'operation',
          value: { type: 1 as const, value: DomainJobOperation.BACKUP },
        },
        { field: 'data_total', value: { type: 4 as const, value: 100n } },
      ],
    })),
    domainAbortJob: jest.fn(async () => undefined),
    domainListAllCheckpoints: jest.fn(async () => ({
      checkpoints: [
        { name: 'c1', dom },
        { name: 'c2', dom },
      ],
      ret: 2,
    })),
    domainCheckpointGetXmlDesc: jest.fn(
      async ({ checkpoint }: { checkpoint: { name: string } }) => ({
        xml:
          checkpoint.name === 'c1'
            ? checkpointXml('c1', 1_700_000_000)
            : checkpointXml(checkpoint.name, 1_800_000_000, 'c1'),
      }),
    ),
    domainCheckpointCreateXml: jest.fn(async () => ({
      checkpoint: { name: 'c3', dom },
    })),
    domainCheckpointLookupByName: jest.fn(
      async ({ name }: { name: string }) => {
        if (name === 'missing')
          throw libvirtError(ErrorNumber.ERR_NO_DOMAIN_CHECKPOINT);
        return { checkpoint: { name, dom } };
      },
    ),
    domainCheckpointDelete: jest.fn(async () => undefined),
    domainBackupBegin: jest.fn(async () => undefined),
    domainBackupGetXmlDesc: jest.fn(async () => {
      throw libvirtError(ErrorNumber.ERR_NO_DOMAIN_BACKUP);
    }),
    domainFsfreeze: jest.fn(async () => ({ filesystems: 2 })),
    domainFsthaw: jest.fn(async () => {
      throw libvirtError(ErrorNumber.ERR_AGENT_UNRESPONSIVE);
    }),
  };
  const calls = {
    call: jest.fn(async (_options: unknown, fn: HostCallFunction<unknown>) => {
      try {
        return await callOn(client, fn);
      } catch (error) {
        throw mapLibvirtError(error);
      }
    }),
  };
  const service = new LibvirtMachineStorageService(calls as never);

  beforeEach(() => {
    jest.clearAllMocks();
    jobFound = 1;
    dom = { name: 'vm', uuid: parseUuid(UUID) as Uint8Array, id: 4 };
  });

  it('lists disks with sizes, backing chain and the running job, skipping empty drives', async () => {
    const disks = await service.listDisks(ref);

    expect(disks[0]).toEqual({
      target: 'vda',
      device: 'disk',
      bus: 'virtio',
      source: { kind: 'file', path: '/images/vm.qcow2' },
      format: 'qcow2',
      readonly: false,
      capacityBytes: 20 * 1024 ** 3,
      allocationBytes: 3 * 1024 ** 3,
      physicalBytes: 4 * 1024 ** 3,
      backingChain: [
        {
          index: 1,
          source: { kind: 'file', path: '/images/base.qcow2' },
          format: 'qcow2',
        },
      ],
      job: {
        kind: 'active-commit',
        current: 10,
        end: 20,
        bandwidthMiBs: 0,
        ready: false,
      },
    });
    expect(disks[1]).toMatchObject({
      target: 'sda',
      source: null,
      capacityBytes: null,
      job: null,
    });
    expect(client.domainGetBlockInfo).toHaveBeenCalledTimes(1);
    expect(client.domainGetXmlDesc).toHaveBeenCalledWith(
      { dom: domainHandle(dom.uuid), flags: 0 },
      expect.anything(),
    );
  });

  it('asks a machine that is off for no block jobs', async () => {
    dom = { ...dom, id: -1 };

    const disks = await service.listDisks(ref);

    expect(disks[0].job).toBeNull();
    expect(client.domainGetBlockJobInfo).not.toHaveBeenCalled();
  });

  describe('setMedia', () => {
    const volume = { poolUuid: UUID, volume: 'virtio-win.iso' };
    const { CONFIG, LIVE } = DomainModificationImpact;

    it('changes the disc of a running machine now and for its next start', async () => {
      expect(await service.setMedia(ref, { target: 'sda', volume })).toEqual({
        appliesAt: 'now',
      });

      const updates = client.domainUpdateDeviceFlags.mock.calls.map(
        ([request]) => request,
      );
      expect(updates.map(({ flags }) => flags)).toEqual([LIVE, CONFIG]);
      for (const { xml } of updates) {
        expect(xml).toContain('pool="iso" volume="virtio-win.iso"');
        expect(xml).toContain('dev="sda"');
      }
    });

    it('changes only the stored definition of a machine that is off', async () => {
      dom = { ...dom, id: -1 };
      await service.setMedia(ref, { target: 'sda', volume: null });

      expect(client.domainUpdateDeviceFlags).toHaveBeenCalledTimes(1);
      expect(client.domainUpdateDeviceFlags.mock.calls[0][0]).toMatchObject({
        flags: CONFIG,
        xml: expect.not.stringContaining('<source'),
      });
    });

    it('adds a drive that a running machine gets at its next start', async () => {
      const withoutDrive = domainXml.replace(
        /<disk type='file' device='cdrom'>.*/,
        '',
      );
      client.domainGetXmlDesc
        .mockResolvedValueOnce({ xml: withoutDrive })
        .mockResolvedValueOnce({ xml: withoutDrive });
      expect(await service.setMedia(ref, { target: null, volume })).toEqual({
        appliesAt: 'next-start',
      });
      expect(client.domainAttachDeviceFlags.mock.calls[0][0]).toMatchObject({
        flags: CONFIG,
        xml: expect.stringContaining('device="cdrom"'),
      });
    });

    it('uses the drive that waits for the next start instead of adding another', async () => {
      client.domainGetXmlDesc
        .mockResolvedValueOnce({ xml: domainXml })
        .mockResolvedValueOnce({
          xml: domainXml.replace(/<disk type='file' device='cdrom'>.*/, ''),
        });
      expect(await service.setMedia(ref, { target: null, volume })).toEqual({
        appliesAt: 'next-start',
      });
      expect(client.domainAttachDeviceFlags).not.toHaveBeenCalled();
      expect(client.domainUpdateDeviceFlags.mock.calls).toEqual([
        [expect.objectContaining({ flags: CONFIG }), expect.anything()],
      ]);
    });

    it('says when the guest holds the disc, and leaves the stored definition', async () => {
      client.domainUpdateDeviceFlags.mockRejectedValueOnce(
        libvirtError(
          ErrorNumber.ERR_OPERATION_FAILED,
          'tray of device is locked',
        ),
      );
      await expect(
        service.setMedia(ref, { target: 'sda', volume: null }),
      ).rejects.toMatchObject({ kind: 'InvalidState', reason: 'media_locked' });
      expect(client.domainUpdateDeviceFlags).toHaveBeenCalledTimes(1);
    });

    it('touches no disk that is not a CD drive', async () => {
      await rejects(
        service.setMedia(ref, { target: 'vda', volume }),
        'NotFound',
      );
      expect(client.domainUpdateDeviceFlags).not.toHaveBeenCalled();
    });
  });

  it('grows a running disk by bytes', async () => {
    await service.resizeDisk(ref, 'vda', 30 * 1024 ** 3);

    expect(client.domainBlockResize).toHaveBeenCalledWith(
      {
        dom,
        disk: 'vda',
        size: 30n * GIB,
        flags: DomainBlockResizeFlags.BYTES,
      },
      expect.anything(),
    );
  });

  it('refuses to shrink a disk, to resize a stopped machine or an unknown disk', async () => {
    await rejects(
      service.resizeDisk(ref, 'vda', 10 * 1024 ** 3),
      'InvalidState',
      'A disk can only grow: the new size is smaller than the current one.',
    );
    await rejects(service.resizeDisk(ref, 'vdz', 30 * 1024 ** 3), 'NotFound');
    await rejects(
      service.resizeDisk(ref, 'sda', 30 * 1024 ** 3),
      'Unsupported',
    );
    dom = { ...dom, id: -1 };
    await rejects(
      service.resizeDisk(ref, 'vda', 30 * 1024 ** 3),
      'InvalidState',
    );
    expect(client.domainBlockResize).not.toHaveBeenCalled();
  });

  it('changes nothing when the size stays the same', async () => {
    await service.resizeDisk(ref, 'vda', 20 * 1024 ** 3);

    expect(client.domainBlockResize).not.toHaveBeenCalled();
  });

  it('starts an active commit down to a backing image and answers with its progress', async () => {
    const job = await service.startBlockJob(ref, 'vda', {
      kind: 'commit',
      base: 1,
      active: true,
      bandwidthMiBs: 20,
    });

    expect(client.domainBlockCommit).toHaveBeenCalledWith(
      {
        dom,
        disk: 'vda',
        base: 'vda[1]',
        top: null,
        bandwidth: 20n,
        flags: DomainBlockCommitFlags.ACTIVE,
      },
      expect.anything(),
    );
    expect(job?.kind).toBe('active-commit');
  });

  describe('a commit', () => {
    /** Below the active image: 3, 1 and 2, as snapshots and earlier jobs can leave libvirt's numbers. */
    const deepXml = domainXml.replace("index='2'", "index='4'").replace(
      /<backingStore type[^]*<backingStore\/>\s*<\/backingStore>/,
      `<backingStore type='file' index='3'><source file='/images/c.qcow2'/>
          <backingStore type='file' index='1'><source file='/images/a.qcow2'/>
            <backingStore type='file' index='2'><source file='/images/b.qcow2'/><backingStore/></backingStore>
          </backingStore>
        </backingStore>`,
    );
    const commit = (request: object) =>
      service.startBlockJob(ref, 'vda', {
        kind: 'commit',
        ...request,
      } as never);

    beforeEach(() => {
      client.domainGetXmlDesc.mockResolvedValue({ xml: deepXml });
    });
    afterEach(() => {
      client.domainGetXmlDesc.mockResolvedValue({ xml: domainXml });
    });

    it.each([
      [{ active: true, base: 3 }, null, 'vda[3]', true],
      [{ active: true, base: 2 }, null, 'vda[2]', true],
      [{ active: false, top: 3, base: 1 }, 'vda[3]', 'vda[1]', false],
      [{ active: false, top: 1, base: 2 }, 'vda[1]', 'vda[2]', false],
      [{ active: false, top: 3, base: 2 }, 'vda[3]', 'vda[2]', false],
    ])('tells libvirt exactly %j', async (request, top, base, active) => {
      await commit(request);
      expect(client.domainBlockCommit).toHaveBeenCalledWith(
        {
          dom,
          disk: 'vda',
          base,
          top,
          bandwidth: 0n,
          flags: active ? DomainBlockCommitFlags.ACTIVE : 0,
        },
        expect.anything(),
      );
    });

    it.each([
      ['no image to merge into', { active: true }, 'Unsupported'],
      [
        'a null image to merge into',
        { active: true, base: null },
        'Unsupported',
      ],
      ['no image to start from', { active: false, base: 2 }, 'Unsupported'],
      ['two starts', { active: true, top: 3, base: 2 }, 'Unsupported'],
      [
        'a base above the start',
        { active: false, top: 1, base: 3 },
        'Unsupported',
      ],
      [
        'the start as its base',
        { active: false, top: 1, base: 1 },
        'Unsupported',
      ],
      ['a base that is gone', { active: true, base: 7 }, 'InvalidState'],
      [
        'a start that is gone',
        { active: false, top: 7, base: 2 },
        'InvalidState',
      ],
      ['the active image as a base', { active: true, base: 4 }, 'InvalidState'],
    ] as const)('is refused with %s', async (_label, request, kind) => {
      await rejects(commit(request), kind);
      expect(client.domainBlockCommit).not.toHaveBeenCalled();
    });

    it('checks the image a rebase keeps as well', async () => {
      await rejects(
        service.startBlockJob(ref, 'vda', { kind: 'rebase', base: 7 }),
        'InvalidState',
      );
      expect(client.domainBlockRebase).not.toHaveBeenCalled();
    });
  });

  it('starts pull, rebase and copy jobs with libvirt’s arguments', async () => {
    await service.startBlockJob(ref, 'vda', { kind: 'pull' });
    await service.startBlockJob(ref, 'vda', { kind: 'rebase', base: 1 });
    await service.startBlockJob(ref, 'vda', {
      kind: 'copy',
      destination: { type: 'file', path: '/mirror/vda.qcow2', format: 'qcow2' },
      shallow: true,
      reuseExternal: false,
      bandwidthMiBs: 1,
    });

    expect(client.domainBlockPull).toHaveBeenCalledWith(
      { dom, path: 'vda', bandwidth: 0n, flags: 0 },
      expect.anything(),
    );
    expect(client.domainBlockRebase).toHaveBeenCalledWith(
      { dom, path: 'vda', base: 'vda[1]', bandwidth: 0n, flags: 0 },
      expect.anything(),
    );
    const [copy] = client.domainBlockCopy.mock.calls[0] as unknown as [
      { destxml: string; params: unknown; flags: number },
    ];
    const destination = parseXml(copy.destxml, 'disk').root;
    expect(attribute(firstChild(destination, 'source')!, 'file')).toBe(
      '/mirror/vda.qcow2',
    );
    expect(copy.params).toEqual([
      { field: 'bandwidth', value: { type: 4, value: 1024n * 1024n } },
    ]);
    expect(copy.flags).toBe(1);
  });

  it('refuses a block job on an invalid target before asking the host', async () => {
    await rejects(
      service.startBlockJob(ref, 'vda]', { kind: 'pull' }),
      'Unsupported',
    );
    await rejects(
      service.startBlockJob(ref, 'vda', {
        kind: 'copy',
        destination: { type: 'file', path: 'mirror.qcow2', format: 'qcow2' },
        shallow: false,
        reuseExternal: false,
      }),
      'Unsupported',
    );
    expect(calls.call).not.toHaveBeenCalled();
  });

  it('pivots and throttles the job of a running disk', async () => {
    await service.abortBlockJob(ref, 'vda', true);
    await service.setBlockJobSpeed(ref, 'vda', 5);

    expect(client.domainBlockJobAbort).toHaveBeenCalledWith(
      { dom, path: 'vda', flags: DomainBlockJobAbortFlags.PIVOT },
      expect.anything(),
    );
    expect(client.domainBlockJobSetSpeed).toHaveBeenCalledWith(
      { dom, path: 'vda', bandwidth: 5n, flags: 0 },
      expect.anything(),
    );
  });

  it('reads the running or the last completed domain job', async () => {
    const stats = await service.jobStats(ref, { completed: true });

    expect(client.domainGetJobStats).toHaveBeenCalledWith(
      {
        dom: domainHandle(dom.uuid),
        flags: DomainGetJobStatsFlags.COMPLETED,
      },
      expect.anything(),
    );
    expect(stats).toMatchObject({
      type: 'unbounded',
      operation: 'backup',
      dataTotalBytes: 100,
      memoryTotalBytes: null,
    });
    await service.abortJob(ref);
    expect(client.domainAbortJob).toHaveBeenCalledWith(
      { dom },
      expect.anything(),
    );
  });

  it('lists checkpoints newest first without their domain XML', async () => {
    const checkpoints = await service.listCheckpoints(ref);

    expect(checkpoints.map((checkpoint) => checkpoint.name)).toEqual([
      'c2',
      'c1',
    ]);
    expect(checkpoints[0]).toEqual({
      name: 'c2',
      description: null,
      createdAtMs: 1_800_000_000_000,
      parent: 'c1',
      disks: [{ target: 'vda', bitmap: 'c2' }],
    });
    expect(client.domainCheckpointGetXmlDesc).toHaveBeenCalledWith(
      expect.objectContaining({ flags: DomainCheckpointXMLFlags.NO_DOMAIN }),
      expect.anything(),
    );
  });

  it('creates a quiesced checkpoint of the chosen disks', async () => {
    const checkpoint = await service.createCheckpoint(ref, {
      name: 'c3',
      disks: [{ target: 'vda', include: true }],
      quiesce: true,
    });

    expect(client.domainCheckpointCreateXml).toHaveBeenCalledWith(
      expect.objectContaining({ flags: DomainCheckpointCreateFlags.QUIESCE }),
      expect.anything(),
    );
    expect(checkpoint.name).toBe('c3');
    await rejects(
      service.createCheckpoint(ref, {
        name: 'c4',
        disks: [{ target: 'vdz', include: true }],
      }),
      'NotFound',
    );
  });

  it('deletes a checkpoint with its children, and reports an unknown one as not found', async () => {
    await service.deleteCheckpoint(ref, 'c1', { children: 'children' });

    expect(client.domainCheckpointDelete).toHaveBeenCalledWith(
      {
        checkpoint: { name: 'c1', dom },
        flags: DomainCheckpointDeleteFlags.CHILDREN,
      },
      expect.anything(),
    );
    await rejects(service.deleteCheckpoint(ref, 'missing'), 'NotFound');
  });

  it('begins a push backup with a checkpoint for the next incremental one', async () => {
    await service.beginBackup(ref, {
      disks: [
        { target: 'vda', include: true },
        { target: 'sda', include: false },
      ],
      destinationDir: '/srv/backups/vm',
      incrementalFrom: 'c2',
      checkpointName: 'c3',
      format: 'qcow2',
    });

    const [args] = client.domainBackupBegin.mock.calls[0] as unknown as [
      { backupXml: string; checkpointXml: string | null; flags: number },
    ];
    const disks = childElements(
      firstChild(parseXml(args.backupXml, 'domainbackup').root, 'disks')!,
      'disk',
    );
    expect(attribute(firstChild(disks[0], 'target')!, 'file')).toBe(
      '/srv/backups/vm/vda.qcow2',
    );
    expect(args.checkpointXml).toContain('<name>c3</name>');
    expect(args.flags).toBe(0);
  });

  it('refuses a backup of a disk the machine does not have', async () => {
    await rejects(
      service.beginBackup(ref, {
        disks: [{ target: 'vdz', include: true }],
        destinationDir: '/srv/backups/vm',
        format: 'qcow2',
      }),
      'NotFound',
    );
    expect(client.domainBackupBegin).not.toHaveBeenCalled();
  });

  it('reads no backup when none runs', async () => {
    expect(await service.backup(ref)).toBeNull();
    dom = { ...dom, id: -1 };
    expect(await service.backup(ref)).toBeNull();
    expect(client.domainBackupGetXmlDesc).toHaveBeenCalledTimes(1);
  });

  it('freezes filesystems and reports a silent guest agent with its own message', async () => {
    expect(await service.freezeFilesystems(ref, ['/'])).toBe(2);
    expect(client.domainFsfreeze).toHaveBeenCalledWith(
      { dom, mountpoints: ['/'], flags: 0 },
      expect.anything(),
    );
    await rejects(
      service.thawFilesystems(ref),
      'InvalidState',
      'The guest agent did not answer.',
    );
    await rejects(service.freezeFilesystems(ref, ['relative']), 'Unsupported');
  });

  it('reports a machine without a guest agent channel as unsupported', async () => {
    client.domainFsfreeze.mockRejectedValueOnce(
      libvirtError(ErrorNumber.ERR_ARGUMENT_UNSUPPORTED),
    );

    await rejects(
      service.freezeFilesystems(ref),
      'Unsupported',
      'The machine has no guest agent channel.',
    );
  });
});
