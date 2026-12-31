import { describe, it, expect } from 'vitest';
import type { DiskSource } from '@rebroid/libvirt-adapter/contracts';
import {
  type CdDrives,
  cdDrivesOf,
  driveForTools,
  drivesWithTools,
} from './guest-tools-drives';

const tools: DiskSource = { kind: 'volume', pool: 'iso', volume: 'tools.iso' };
const other: DiskSource = { kind: 'file', path: '/iso/install.iso' };
const holdsTools = (source: DiskSource) =>
  source.kind === 'volume' && source.volume === 'tools.iso';
const drives = (
  now: CdDrives['now'],
  nextStart: CdDrives['now'] = now,
): CdDrives => ({ running: true, now, nextStart });
const drive = (target: string, source: DiskSource | null) => ({
  target,
  source,
});

describe('driveForTools', () => {
  it.each([
    ['no drive', [], null, false],
    ['an empty one', [drive('sda', other), drive('sdb', null)], 'sdb', false],
    [
      'the one with tools before an empty one',
      [drive('sda', null), drive('sdb', tools)],
      'sdb',
      false,
    ],
    [
      'the last one when all hold other discs',
      [drive('sda', other), drive('sdb', other)],
      'sdb',
      true,
    ],
  ])('takes %s', (_name, now, target, replacesDisc) => {
    expect(driveForTools(drives(now), holdsTools)).toEqual({
      target,
      replacesDisc,
    });
  });
});

describe('drivesWithTools', () => {
  it('names each drive once, also one of the next start', () => {
    expect(
      drivesWithTools(
        drives(
          [drive('sda', tools), drive('sdb', other)],
          [drive('sda', tools), drive('sdc', tools)],
        ),
        holdsTools,
      ),
    ).toEqual(['sda', 'sdc']);
  });
});

describe('cdDrivesOf', () => {
  it('reads the CD drives of the running machine and of its definition', () => {
    const disk = (fields: Record<string, string | null>) => ({
      id: `disk:${fields.target}`,
      kind: 'disk' as const,
      summary: '',
      xml: '',
      fields,
    });
    expect(
      cdDrivesOf(
        [
          { target: 'vda', device: 'disk', source: other },
          { target: 'sda', device: 'cdrom', source: tools },
        ] as never,
        {
          running: true,
          persistent: true,
          devices: [
            disk({ device: 'disk', target: 'vda', sourceType: 'file' }),
            disk({
              device: 'cdrom',
              target: 'sda',
              sourceType: 'file',
              file: null,
            }),
            disk({
              device: 'cdrom',
              target: 'sdb',
              sourceType: 'volume',
              pool: 'iso',
              volume: 'tools.iso',
            }),
          ],
        },
      ),
    ).toEqual({
      running: true,
      now: [drive('sda', tools)],
      nextStart: [drive('sda', null), drive('sdb', tools)],
    });
  });
});
