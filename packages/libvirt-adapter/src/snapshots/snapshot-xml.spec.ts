import { describe, it, expect } from 'vitest';
import { snapshotOf } from './snapshot-xml';

const xml = `<domainsnapshot>
  <name>before-update</name>
  <description>Clean install</description>
  <state>running</state>
  <parent><name>base</name></parent>
  <creationTime>1766300000</creationTime>
  <memory snapshot='internal'/>
  <disks>
    <disk name='vda' snapshot='internal'><source file='/var/lib/libvirt/images/a.qcow2'/></disk>
    <disk name='sda' snapshot='no'/>
  </disks>
  <domain type='kvm'><name>win10</name></domain>
</domainsnapshot>`;

describe('snapshot XML', () => {
  it('reads a snapshot without its disk paths', () => {
    expect(snapshotOf(xml, true)).toEqual({
      name: 'before-update',
      description: 'Clean install',
      createdAtMs: 1766300000000,
      state: 'running',
      parent: 'base',
      current: true,
      memory: 'internal',
      disks: [{ target: 'vda', location: 'internal' }],
    });
  });
});
