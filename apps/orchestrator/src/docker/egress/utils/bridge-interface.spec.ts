import { describe, it, expect } from 'vitest';
import {
  engineFlavorFromVersion,
  resolveBridgeInterface,
} from './bridge-interface';

const id = 'f3a9c2b1d4e5'.padEnd(64, '0');

describe('resolveBridgeInterface', () => {
  it('uses the explicit bridge name option', () => {
    expect(
      resolveBridgeInterface(
        {
          Id: id,
          Driver: 'bridge',
          Options: { 'com.docker.network.bridge.name': 'rbeg7' },
        },
        'docker',
      ),
    ).toBe('rbeg7');
  });

  it("uses Podman's network interface field", () => {
    expect(
      resolveBridgeInterface(
        { Id: id, Driver: 'bridge', network_interface: 'podman3' },
        'podman',
      ),
    ).toBe('podman3');
  });

  it("derives Docker's default name for a user-defined bridge", () => {
    expect(resolveBridgeInterface({ Id: id, Driver: 'bridge' }, 'docker')).toBe(
      'br-f3a9c2b1d4e5',
    );
  });

  it.each([
    ['an unknown engine', { Id: id, Driver: 'bridge' }, 'unknown'],
    ['Podman without a name', { Id: id, Driver: 'bridge' }, 'podman'],
    ['a non-bridge driver', { Id: id, Driver: 'macvlan' }, 'docker'],
    [
      'an invalid name',
      {
        Id: id,
        Driver: 'bridge',
        Options: { 'com.docker.network.bridge.name': 'bad name; drop' },
      },
      'docker',
    ],
  ] as const)('returns null for %s', (_case, inspect, flavor) => {
    expect(resolveBridgeInterface(inspect, flavor)).toBeNull();
  });
});

describe('engineFlavorFromVersion', () => {
  it.each([
    [{ Components: [{ Name: 'Engine' }, { Name: 'containerd' }] }, 'docker'],
    [{ Components: [{ Name: 'Podman Engine' }] }, 'podman'],
    [{}, 'unknown'],
    [null, 'unknown'],
  ])('identifies %j as %s', (version, flavor) => {
    expect(engineFlavorFromVersion(version)).toBe(flavor);
  });
});
