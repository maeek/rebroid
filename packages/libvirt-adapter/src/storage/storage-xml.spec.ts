import { describe, it, expect } from 'vitest';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import {
  attribute,
  childElements,
  firstChild,
  parseXml,
  textOf,
} from '../xml/xml-document';
import {
  backupOf,
  backupRequestXml,
  blockCopyDestinationXml,
  checkpointOf,
  checkpointRequestXml,
  domainDisksOf,
} from './storage-xml';

const liveXml = `<domain type='kvm' id='3'>
  <name>vm</name>
  <devices>
    <disk type='file' device='disk'>
      <driver name='qemu' type='qcow2'/>
      <source file='/images/top.qcow2' index='3'/>
      <backingStore type='file' index='2'>
        <format type='qcow2'/>
        <source file='/images/mid.qcow2'/>
        <backingStore type='file' index='1'>
          <format type='raw'/>
          <source file='/images/base.img'/>
          <backingStore/>
        </backingStore>
      </backingStore>
      <target dev='vda' bus='virtio'/>
    </disk>
    <disk type='volume' device='disk'>
      <driver name='qemu' type='raw'/>
      <source pool='default' volume='data.img'/>
      <target dev='vdb' bus='virtio'/>
    </disk>
    <disk type='network' device='disk'>
      <source protocol='rbd' name='pool/image'><host name='ceph.example' port='6789'/><auth username='admin'/></source>
      <target dev='vdc' bus='virtio'/>
    </disk>
    <disk type='file' device='cdrom'>
      <target dev='sda' bus='sata'/>
      <readonly/>
    </disk>
    <disk type='file' device='disk'><source file='/images/untargeted.qcow2'/></disk>
  </devices>
</domain>`;

const unsupported = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(LibvirtAdapterError);
    expect((error as LibvirtAdapterError).kind).toBe('Unsupported');
    return;
  }
  throw new Error('Expected the request to be refused.');
};

describe('storage XML', () => {
  it('reads disks with their backing chain, nearest image first', () => {
    const disks = domainDisksOf(liveXml);

    expect(disks.map((disk) => disk.target)).toEqual([
      'vda',
      'vdb',
      'vdc',
      'sda',
    ]);
    expect(disks[0]).toEqual({
      target: 'vda',
      device: 'disk',
      bus: 'virtio',
      source: { kind: 'file', path: '/images/top.qcow2' },
      format: 'qcow2',
      readonly: false,
      backingChain: [
        {
          index: 2,
          source: { kind: 'file', path: '/images/mid.qcow2' },
          format: 'qcow2',
        },
        {
          index: 1,
          source: { kind: 'file', path: '/images/base.img' },
          format: 'raw',
        },
      ],
    });
  });

  it('summarizes volume and network sources without hosts or credentials', () => {
    const [, volume, network, cdrom] = domainDisksOf(liveXml);

    expect(volume.source).toEqual({
      kind: 'volume',
      pool: 'default',
      volume: 'data.img',
    });
    expect(network.source).toEqual({
      kind: 'network',
      protocol: 'rbd',
      name: 'pool/image',
    });
    expect(JSON.stringify(network)).not.toContain('ceph.example');
    expect(cdrom).toMatchObject({
      device: 'cdrom',
      source: null,
      readonly: true,
      backingChain: [],
    });
  });

  it('builds a block copy destination and refuses relative or traversing paths', () => {
    const root = parseXml(
      blockCopyDestinationXml({
        path: '/backups/a "b".qcow2',
        format: 'qcow2',
      }),
      'disk',
    ).root;

    expect(attribute(root, 'type')).toBe('file');
    expect(attribute(firstChild(root, 'source')!, 'file')).toBe(
      '/backups/a "b".qcow2',
    );
    expect(attribute(firstChild(root, 'driver')!, 'type')).toBe('qcow2');
    unsupported(() =>
      blockCopyDestinationXml({ path: 'relative.qcow2', format: 'qcow2' }),
    );
    unsupported(() =>
      blockCopyDestinationXml({ path: '/a/../etc/x', format: 'qcow2' }),
    );
    unsupported(() =>
      blockCopyDestinationXml({ path: '/a/b.vmdk', format: 'vmdk' }),
    );
  });

  it('reads a checkpoint and the disks it tracks', () => {
    expect(
      checkpointOf(`<domaincheckpoint>
  <name>c2</name>
  <description>Nightly</description>
  <parent><name>c1</name></parent>
  <creationTime>1766300000</creationTime>
  <disks>
    <disk name='vda' checkpoint='bitmap' bitmap='c2'/>
    <disk name='sda' checkpoint='no'/>
  </disks>
</domaincheckpoint>`),
    ).toEqual({
      name: 'c2',
      description: 'Nightly',
      createdAtMs: 1766300000000,
      parent: 'c1',
      disks: [{ target: 'vda', bitmap: 'c2' }],
    });
  });

  it('asks for a checkpoint with escaped text and the chosen disks', () => {
    const xml = checkpointRequestXml({
      name: 'c1',
      description: '<b> & "c"',
      disks: [
        { target: 'vda', include: true },
        { target: 'vdb', include: false },
      ],
    });
    const root = parseXml(xml, 'domaincheckpoint').root;

    expect(textOf(firstChild(root, 'description'))).toBe('<b> & "c"');
    expect(xml).not.toContain('<b>');
    expect(
      childElements(firstChild(root, 'disks')!, 'disk').map((disk) => [
        attribute(disk, 'name'),
        attribute(disk, 'checkpoint'),
      ]),
    ).toEqual([
      ['vda', 'bitmap'],
      ['vdb', 'no'],
    ]);
    unsupported(() => checkpointRequestXml({ name: '../c' }));
    unsupported(() =>
      checkpointRequestXml({
        name: 'c',
        disks: [{ target: 'vda/../x', include: true }],
      }),
    );
  });

  it('builds a push backup whose files are named only by the disk target', () => {
    const { backupXml, checkpointXml } = backupRequestXml({
      disks: [
        { target: 'vda', include: true },
        { target: 'sda', include: false },
      ],
      destinationDir: '/srv/backups/vm/',
      incrementalFrom: 'c1',
      checkpointName: 'c2',
      format: 'qcow2',
    });
    const root = parseXml(backupXml, 'domainbackup').root;
    const [vda, sda] = childElements(firstChild(root, 'disks')!, 'disk');

    expect(attribute(root, 'mode')).toBe('push');
    expect(textOf(firstChild(root, 'incremental'))).toBe('c1');
    expect(attribute(vda, 'backup')).toBe('yes');
    expect(attribute(vda, 'type')).toBe('file');
    expect(attribute(firstChild(vda, 'target')!, 'file')).toBe(
      '/srv/backups/vm/vda.qcow2',
    );
    expect(attribute(firstChild(vda, 'driver')!, 'type')).toBe('qcow2');
    expect(attribute(sda, 'backup')).toBe('no');
    expect(childElements(sda)).toEqual([]);
    const checkpoint = parseXml(checkpointXml!, 'domaincheckpoint').root;
    expect(textOf(firstChild(checkpoint, 'name'))).toBe('c2');
    expect(backupOf(backupXml)).toEqual({
      mode: 'push',
      incremental: 'c1',
      disks: [
        {
          target: 'vda',
          included: true,
          destination: '/srv/backups/vm/vda.qcow2',
          format: 'qcow2',
        },
        { target: 'sda', included: false, destination: null, format: null },
      ],
    });
  });

  it('refuses backups to unsafe directories, of no disks or with bad targets', () => {
    const base = {
      disks: [{ target: 'vda', include: true }],
      destinationDir: '/srv/backups',
      format: 'qcow2' as const,
    };

    expect(backupRequestXml(base).checkpointXml).toBeNull();
    unsupported(() =>
      backupRequestXml({ ...base, destinationDir: 'srv/backups' }),
    );
    unsupported(() =>
      backupRequestXml({ ...base, destinationDir: '/srv/../etc' }),
    );
    unsupported(() => backupRequestXml({ ...base, destinationDir: '/' }));
    unsupported(() =>
      backupRequestXml({ ...base, disks: [{ target: 'vda', include: false }] }),
    );
    unsupported(() =>
      backupRequestXml({
        ...base,
        disks: [{ target: '../vda', include: true }],
      }),
    );
    unsupported(() =>
      backupRequestXml({
        ...base,
        disks: [
          { target: 'vda', include: true },
          { target: 'vda', include: false },
        ],
      }),
    );
    unsupported(() => backupRequestXml({ ...base, checkpointName: 'a/b' }));
  });

  it('leaves a pull backup’s server and scratch files out', () => {
    const backup = backupOf(`<domainbackup mode='pull'>
  <server transport='unix' socket='/run/backup.sock'/>
  <disks><disk name='vda' backup='yes' type='file'><scratch file='/tmp/s.qcow2'/></disk></disks>
</domainbackup>`);

    expect(backup).toEqual({
      mode: 'pull',
      incremental: null,
      disks: [
        { target: 'vda', included: true, destination: null, format: null },
      ],
    });
  });
});
