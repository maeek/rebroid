import type Dockerode from 'dockerode';
import { inventoryVolumesFromSummary } from './platform-volume.utils';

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
