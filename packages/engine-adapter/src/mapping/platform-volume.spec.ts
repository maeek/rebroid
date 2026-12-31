import { describe, it, expect } from 'vitest';
import type Dockerode from 'dockerode';
import { inventoryVolumesFromSummary } from './platform-volume';

const container = (
  id: string,
  name: string,
  labels: Record<string, string> = {},
) =>
  ({
    Id: id,
    Names: [`/${name}`],
    Labels: labels,
    Mounts: [{ Type: 'volume', Name: 'data', RW: true }],
  }) as unknown as Dockerode.ContainerInfo;

describe('inventoryVolumesFromSummary', () => {
  it.each([
    ['a device from before the kind label', {}, 'android'],
    [
      'another kind of machine',
      { 'com.rebroid.kind': 'container-workspace' },
      'container-workspace',
    ],
    [
      'a volume Rebroid does not manage',
      { 'com.rebroid.managed': 'false' },
      null,
    ],
  ])('reads the kind of %s', (_case, labels: Record<string, string>, kind) => {
    const [volume] = inventoryVolumesFromSummary(
      [
        {
          Name: 'data',
          Driver: 'local',
          Scope: 'local',
          Mountpoint: '/data',
          Labels: {
            'com.rebroid.managed': 'true',
            'com.rebroid.application-id': 'app-1',
            ...labels,
          },
          Options: null,
        },
      ],
      [],
    );

    expect(volume.kind).toBe(kind);
  });

  it('lists the containers that mount a volume, leaving out the read-only size helper', () => {
    const [volume] = inventoryVolumesFromSummary(
      [
        {
          Name: 'data',
          Driver: 'local',
          Scope: 'local',
          Mountpoint: '/data',
          Labels: {},
          Options: null,
        },
      ],
      [
        container('device', 'rebroid-device'),
        container('helper', 'rebroid-volume-size-worker-1a2b3c4d', {
          'com.rebroid.component': 'volume-size-worker',
        }),
      ],
    );

    expect(volume.containers).toEqual([
      { id: 'device', name: 'rebroid-device' },
    ]);
  });
});
