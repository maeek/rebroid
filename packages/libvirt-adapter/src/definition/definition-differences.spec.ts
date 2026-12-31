import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  runningDifferences,
  snapshotDifferences,
} from './definition-differences';

/** Read from libvirt 11.3 with the QEMU driver, with secrets. */
const fixture = (name: string) =>
  readFileSync(join(__dirname, 'fixtures', name), 'utf8');
const running = fixture('snapshot-running.xml');
const pending = fixture('snapshot-with-pending.xml');
const stored = fixture('stored.xml');

const replaced = (xml: string, from: string | RegExp, to: string) => {
  const result = xml.replace(from, to);
  expect(result).not.toBe(xml);
  return result;
};
const setting = (name: string) => ({ scope: 'setting', name });
const device = (
  id: string,
  change: string,
  fields: string[] = [],
  beyondFields = false,
) => ({
  scope: 'device',
  id,
  kind: id.split(':')[0],
  change,
  fields,
  beyondFields,
});

/** What reverting to a snapshot of the unchanged machine does after `from` became `to` in its definition. */
const after = (from: string | RegExp, to: string) =>
  snapshotDifferences(
    replaced(running, /<inactiveDomain[\s\S]*<\/inactiveDomain>/, ''),
    replaced(stored, from, to),
  );

describe('snapshotDifferences', () => {
  it('finds nothing in a snapshot of a running machine that did not change', () => {
    expect(snapshotDifferences(running, stored)).toEqual([]);
  });

  it('compares the definition that waited for the next start too', () => {
    expect(snapshotDifferences(pending, stored)).toEqual([
      device('disk:sdb', 'added'),
    ]);
  });

  it('names a snapshot that does not say what it brings back', () => {
    expect(snapshotDifferences('<domainsnapshot/>', stored)).toEqual([
      setting('domain'),
    ]);
  });

  it('tells the amounts from the settings of the same element', () => {
    expect(after('>2</vcpu>', '>4</vcpu>')).toEqual([setting('vcpus')]);
    expect(after(/>\d+<\/memory>/, '>262144</memory>')).toEqual([
      setting('memoryMiB'),
    ]);
    expect(after("<vcpu placement='static'>", "<vcpu cpuset='0'>")).toEqual([
      setting('vcpu'),
    ]);
  });

  it('lets the cores follow the processors', () => {
    expect(
      after(/>2<\/vcpu>([\s\S]*)cores='2'/, ">4</vcpu>$1cores='4'"),
    ).toEqual([setting('vcpus')]);
    expect(after("sockets='1'", "sockets='2'")).toEqual([setting('cpu')]);
  });

  it.each([
    ['memtune', '<memtune><hard_limit unit="KiB">1</hard_limit></memtune>'],
    ['cputune', '<cputune><quota>1000</quota></cputune>'],
    ['blkiotune', '<blkiotune><weight>100</weight></blkiotune>'],
    ['seclabel', '<seclabel type="static" model="dac"/>'],
  ])('finds a %s set since', (name, xml) => {
    expect(after('<devices>', `${xml}<devices>`)).toEqual([setting(name)]);
  });

  it('ignores names, notes, the default label and guest addresses', () => {
    expect(
      after(
        '<devices>',
        '<title>x</title><metadata/><seclabel type="dynamic" model="apparmor" relabel="yes"/><devices>',
      ),
    ).toEqual([]);
    expect(after(/(<target dev='vda'[^>]*>\s*)<address[^>]*>/, '$1')).toEqual(
      [],
    );
    expect(after('</devices>', '<controller type="scsi"/></devices>')).toEqual(
      [],
    );
  });

  it('names the fields of a device that differ', () => {
    expect(after("dev='vda' bus='virtio'", "dev='vda' bus='sata'")).toEqual([
      device('disk:vda', 'changed', ['bus']),
    ]);
    expect(after("type='qcow2'", "type='raw'")).toEqual([
      device('disk:vda', 'changed', ['format']),
    ]);
  });

  it('says when a device differs in more than its fields', () => {
    const burst =
      '<iotune><total_bytes_sec_max>9</total_bytes_sec_max></iotune>';
    expect(
      after(
        /<target dev='vda' bus='virtio'\/>/,
        `<target dev='vda' bus='sata'/>${burst}`,
      ),
    ).toEqual([device('disk:vda', 'changed', ['bus'], true)]);
  });

  it('notices a replaced console password and never returns it', () => {
    const changes = after("passwd='secret'", "passwd='replaced'");
    expect(changes).toEqual([device('graphics:0', 'changed', [], true)]);
    expect(JSON.stringify(changes)).not.toMatch(/secret|replaced/);
  });

  it('tells a device the revert brings back from one it drops', () => {
    expect(after(/<interface[\s\S]*<\/interface>/, '')).toEqual([
      device('interface:52:54:00:11:22:33', 'added'),
    ]);
    expect(
      after(
        '</devices>',
        '<disk type="file"><target dev="vdb" bus="virtio"/></disk></devices>',
      ),
    ).toEqual([device('disk:vdb', 'removed')]);
  });

  it('finds other devices, the emulator and evdev input', () => {
    expect(
      after('</devices>', '<hostdev mode="subsystem" type="usb"/></devices>'),
    ).toEqual([setting('hostdev')]);
    expect(after('<emulator>', '<emulator>/other')).toEqual([
      setting('emulator'),
    ]);
    expect(
      after(
        '</devices>',
        '<input type="evdev"><source dev="/dev/input/event0"/></input></devices>',
      ),
    ).toEqual([setting('input')]);
  });
});

describe('runningDifferences', () => {
  const started = fixture('started.xml');
  const startedStored = fixture('started-stored.xml');
  const waiting = (from: string | RegExp, to: string) =>
    runningDifferences(started, replaced(startedStored, from, to));

  it('finds nothing while nothing waits for the next start', () => {
    expect(runningDifferences(started, startedStored)).toEqual([]);
  });

  it('names what an owner is not shown as waiting', () => {
    expect(
      waiting('<os>', '<cputune><quota>1000</quota></cputune><os>'),
    ).toEqual([setting('cputune')]);
    expect(waiting("passwd='secret'", "passwd='other'")).toEqual([
      device('graphics:0', 'changed', [], true),
    ]);
  });

  it('tells a device that comes back from one that goes', () => {
    expect(waiting(/<interface[\s\S]*<\/interface>/, '')).toEqual([
      device('interface:52:54:00:11:22:33', 'added'),
    ]);
    expect(
      waiting(
        '</devices>',
        "<disk type='file' device='disk'><source file='/img/b'/><target dev='vdb' bus='virtio'/></disk></devices>",
      ),
    ).toEqual([device('disk:vdb', 'removed')]);
  });

  it('counts a watchdog that does more than the chipset own one', () => {
    expect(waiting("action='reset'", "action='poweroff'")).toEqual([
      setting('watchdog'),
    ]);
  });
});
