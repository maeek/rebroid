import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readFixture } from '../testing/read-fixture';
import { pendingChangesOf } from './definition-drift';

/** A running machine's XML, as `virsh dumpxml` prints it. */
const running = readFixture('machines/virt-manager-linux-uefi.xml');

/** The same machine's stored definition: what libvirt keeps without the runtime-only parts. */
const stored = running
  .replace(" id='3'", '')
  .replace(/\s*<alias name='[^']*'\/>/g, '')
  .replace(/(<source [^>]*) index='\d'/g, '$1')
  .replace(/ portid='[^']*'/, '')
  .replace(/\s*<target dev='vnet3'\/>/, '')
  .replace(" port='5900'", " port='-1'")
  .replace(/\s*<source path='\/dev\/pts\/2'\/>/, '')
  .replace(/ path='\/run\/libvirt[^']*'/, '')
  .replace(/ state='disconnected'/g, '');

describe('pendingChangesOf', () => {
  it('finds nothing when only runtime values differ', () => {
    expect(pendingChangesOf(running, stored)).toEqual([]);
  });

  it('ignores the implicit PS/2 keyboard that migratable XML leaves out', () => {
    const machine = (inputs: string) =>
      `<domain><devices><input type='mouse' bus='ps2'/>${inputs}</devices></domain>`;

    expect(
      pendingChangesOf(
        machine(''),
        machine("<input type='keyboard' bus='ps2'/>"),
      ),
    ).toEqual([]);
  });

  it('ignores the format of a drive without media', () => {
    const drive = (driver: string) =>
      `<domain><devices><disk type='file' device='cdrom'>${driver}<target dev='sdb' bus='sata'/><readonly/></disk></devices></domain>`;

    expect(
      pendingChangesOf(
        drive(''),
        drive("<driver name='qemu' type='raw'/>"),
      ).filter((change) => change.scope === 'device'),
    ).toEqual([]);
  });

  it('reports a NIC added while the machine runs under its editor id', () => {
    const next = stored
      .replace(
        "<vcpu placement='static'>4</vcpu>",
        "<vcpu placement='static'>6</vcpu>",
      )
      .replace(
        '<serial',
        "<interface type='network'><mac address='52:54:00:AA:BB:CC'/><source network='lab'/><model type='e1000e'/></interface><serial",
      );

    expect(pendingChangesOf(running, next)).toEqual([
      {
        scope: 'setting',
        id: 'setting:processor',
        area: 'processor',
        change: 'changed',
        fields: [{ name: 'vcpus', running: '4', next: '6' }],
      },
      expect.objectContaining({
        scope: 'device',
        id: 'interface:52:54:00:aa:bb:cc',
        kind: 'interface',
        change: 'added',
      }),
    ]);
  });

  it('names changed fields of a device and the devices that go away', () => {
    const next = stored
      .replace(
        "<target dev='vda' bus='virtio'/>",
        "<target dev='vda' bus='sata'/>",
      )
      .replace(
        /<disk type='file' device='cdrom'>\s*<driver name='qemu' type='raw'\/>\s*<target dev='sdb'[\s\S]*?<\/disk>/,
        '',
      );

    const changes = pendingChangesOf(running, next);

    expect(changes).toContainEqual(
      expect.objectContaining({
        id: 'disk:vda',
        change: 'changed',
        fields: [{ name: 'bus', running: 'virtio', next: 'sata' }],
      }),
    );
    expect(changes).toContainEqual(
      expect.objectContaining({ id: 'disk:sdb', change: 'removed' }),
    );
    expect(changes).toHaveLength(2);
  });

  it('does not report a host-model CPU as the model it expands to while running', () => {
    const live = running.replace(
      "<cpu mode='host-passthrough' check='none' migratable='on'/>",
      "<cpu mode='custom' match='exact' check='full'><model fallback='forbid'>Skylake-Client-IBRS</model></cpu>",
    );
    const next = stored.replace(
      "<cpu mode='host-passthrough' check='none' migratable='on'/>",
      "<cpu mode='host-model' check='partial'/>",
    );

    expect(pendingChangesOf(live, next)).toEqual([]);
  });

  it('reports platform and boot changes in their own groups', () => {
    const next = stored
      .replace('<on_crash>destroy</on_crash>', '<on_crash>restart</on_crash>')
      .replace("<boot dev='hd'/>", "<boot dev='hd'/><bootmenu enable='yes'/>");

    expect(pendingChangesOf(running, next)).toEqual([
      {
        scope: 'setting',
        id: 'setting:boot',
        area: 'boot',
        change: 'changed',
        fields: [{ name: 'menu', running: 'no', next: 'yes' }],
      },
      {
        scope: 'setting',
        id: 'setting:platform',
        area: 'platform',
        change: 'changed',
        fields: [{ name: 'onCrash', running: 'destroy', next: 'restart' }],
      },
    ]);
  });

  it('never carries a console password', () => {
    const next = stored.replace(
      "autoport='yes'",
      "autoport='yes' passwd='hunter2'",
    );

    expect(JSON.stringify(pendingChangesOf(running, next))).not.toContain(
      'hunter2',
    );
  });

  it('ignores the devices the hypervisor adds itself', () => {
    const read = (name: string) =>
      readFileSync(
        join(__dirname, '../definition/fixtures', name),
        'utf8',
      ).replace(" passwd='secret'", '');
    expect(
      pendingChangesOf(read('started.xml'), read('started-stored.xml')),
    ).toEqual([]);
  });
});
