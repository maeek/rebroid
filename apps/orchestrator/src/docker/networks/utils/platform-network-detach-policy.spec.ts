import { describe, it, expect } from 'vitest';
import {
  platformNetworkDetachRefusal,
  type DetachContainerTarget,
  type DetachNetworkTarget,
} from './platform-network-detach-policy';

const userNetwork: DetachNetworkTarget = {
  name: 'media',
  driver: 'bridge',
  labels: {},
};

const userContainer: DetachContainerTarget = { labels: {} };

const deviceNetwork: DetachNetworkTarget = {
  name: 'rebroid-app-1',
  driver: 'bridge',
  labels: {
    'com.rebroid.managed': 'true',
    'com.rebroid.application-id': 'app-1',
    'com.rebroid.component': 'network',
  },
};

describe('platformNetworkDetachRefusal', () => {
  it('refuses a device container and points to the device settings', () => {
    expect(
      platformNetworkDetachRefusal(deviceNetwork, {
        ...userContainer,
        labels: {
          'com.rebroid.managed': 'true',
          'com.rebroid.application-id': 'app-1',
          'com.rebroid.component': 'runtime',
        },
      }),
    ).toMatch(/device's network settings/);
  });

  it.each(['host', 'null'])('refuses the %s network driver', (driver) => {
    expect(
      platformNetworkDetachRefusal(
        { ...userNetwork, name: driver === 'null' ? 'none' : 'host', driver },
        userContainer,
      ),
    ).toMatch(/cannot be detached/);
  });
});
