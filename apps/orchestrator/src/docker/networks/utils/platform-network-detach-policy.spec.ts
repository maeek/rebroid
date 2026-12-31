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
  it('allows detaching an unmanaged container from an unmanaged network', () => {
    expect(platformNetworkDetachRefusal(userNetwork, userContainer)).toBeNull();
  });

  it('allows detaching a stray container from a device network', () => {
    expect(
      platformNetworkDetachRefusal(deviceNetwork, userContainer),
    ).toBeNull();
  });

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

  it('refuses any container on an egress network', () => {
    expect(
      platformNetworkDetachRefusal(
        {
          name: 'rebroid-egress-0809559347ac',
          driver: 'bridge',
          labels: {
            'com.rebroid.managed': 'true',
            'com.rebroid.component': 'egress-network',
          },
        },
        userContainer,
      ),
    ).toMatch(/Delete the egress gateway instead/);
  });

  it('refuses other Rebroid-managed networks', () => {
    expect(
      platformNetworkDetachRefusal(
        {
          ...userNetwork,
          labels: {
            'com.rebroid.managed': 'true',
            'com.rebroid.component': 'something',
          },
        },
        userContainer,
      ),
    ).toMatch(/Rebroid manages this network/);
  });

  it('refuses managed helpers that belong to no device', () => {
    expect(
      platformNetworkDetachRefusal(userNetwork, {
        ...userContainer,
        labels: {
          'com.rebroid.managed': 'true',
          'com.rebroid.component': 'egress-adapter',
        },
      }),
    ).toMatch(/Rebroid manages this container/);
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
