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
});

describe('runningDifferences', () => {
  const started = fixture('started.xml');
  const startedStored = fixture('started-stored.xml');
  const waiting = (from: string | RegExp, to: string) =>
    runningDifferences(started, replaced(startedStored, from, to));

  it('counts a watchdog that does more than the chipset own one', () => {
    expect(waiting("action='reset'", "action='poweroff'")).toEqual([
      setting('watchdog'),
    ]);
  });
});
