import {
  platformNetworkDetachRefusal,
  type DetachContainerTarget,
  type DetachNetworkTarget,
} from './platform-network-detach-policy';

const services = {
  orchestratorHostname: 'a1b2c3d4e5f6',
  displaySidecar: { name: 'rebroid-display-sidecar' },
};

const userNetwork: DetachNetworkTarget = {
  name: 'media',
  driver: 'bridge',
  labels: {},
};

const userContainer: DetachContainerTarget = {
  id: 'f'.repeat(64),
  name: 'jellyfin',
  hostname: 'jellyfin',
  image: 'jellyfin/jellyfin:latest',
  labels: {},
};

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
    expect(
      platformNetworkDetachRefusal(userNetwork, userContainer, services),
    ).toBeNull();
  });

  it('allows detaching a stray container from a device network', () => {
    expect(
      platformNetworkDetachRefusal(deviceNetwork, userContainer, services),
    ).toBeNull();
  });

  it('refuses a device container and points to the device settings', () => {
    expect(
      platformNetworkDetachRefusal(
        deviceNetwork,
        {
          ...userContainer,
          labels: {
            'com.rebroid.managed': 'true',
            'com.rebroid.application-id': 'app-1',
            'com.rebroid.component': 'runtime',
          },
        },
        services,
      ),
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
        { ...userContainer, image: 'qmcgaw/gluetun' },
        services,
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
        services,
      ),
    ).toMatch(/Rebroid manages this network/);
  });

  it('refuses managed helpers that belong to no device', () => {
    expect(
      platformNetworkDetachRefusal(
        userNetwork,
        {
          ...userContainer,
          labels: {
            'com.rebroid.managed': 'true',
            'com.rebroid.component': 'egress-adapter',
          },
        },
        services,
      ),
    ).toMatch(/Rebroid manages this container/);
  });

  it.each([
    [
      'the orchestrator by id',
      { id: `${services.orchestratorHostname}${'0'.repeat(52)}` },
    ],
    [
      'the orchestrator by hostname',
      { hostname: services.orchestratorHostname },
    ],
    ['the display sidecar by name', { name: 'rebroid-display-sidecar' }],
    [
      'a Rebroid service image',
      { image: 'ghcr.io/example/rebroid/ocr-sidecar:1.0' },
    ],
  ])('refuses %s', (_label, override) => {
    expect(
      platformNetworkDetachRefusal(
        deviceNetwork,
        { ...userContainer, ...override },
        services,
      ),
    ).toMatch(/Rebroid's own service containers/);
  });

  it('matches the display sidecar by its configured id', () => {
    expect(
      platformNetworkDetachRefusal(userNetwork, userContainer, {
        ...services,
        displaySidecar: { id: 'ffffffffffff', name: 'other' },
      }),
    ).toMatch(/Rebroid's own service containers/);
  });

  it.each(['host', 'null'])('refuses the %s network driver', (driver) => {
    expect(
      platformNetworkDetachRefusal(
        { ...userNetwork, name: driver === 'null' ? 'none' : 'host', driver },
        userContainer,
        services,
      ),
    ).toMatch(/cannot be detached/);
  });
});
