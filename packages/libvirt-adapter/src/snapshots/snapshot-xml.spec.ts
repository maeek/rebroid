import { describe, it, expect } from 'vitest';
import { parseXml, textOf, firstChild } from '../xml/xml-document';
import { snapshotOf, snapshotRequestXml } from './snapshot-xml';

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

  it('treats a first snapshot of a stopped machine as having no parent and no memory', () => {
    const snapshot = snapshotOf(
      '<domainsnapshot><name>first</name><state>shutoff</state></domainsnapshot>',
      false,
    );
    expect(snapshot).toMatchObject({
      parent: null,
      memory: 'none',
      createdAtMs: null,
      description: null,
      disks: [],
    });
  });

  it('escapes the name and description it asks for', () => {
    const request = snapshotRequestXml({
      name: 'a',
      description: '<b> & "c"',
    });
    const root = parseXml(request, 'domainsnapshot').root;
    expect(textOf(firstChild(root, 'description'))).toBe('<b> & "c"');
    expect(request).not.toContain('<b>');
  });
});
