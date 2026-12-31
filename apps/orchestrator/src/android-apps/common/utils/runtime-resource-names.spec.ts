import { describe, it, expect } from 'vitest';
import { runtimeResourceNames, runtimeShortId } from './runtime-resource-names';

const id = '98a530d6-1b2c-4d5e-8f90-a1b2c3d4e5f6';

describe('runtimeResourceNames', () => {
  it('names new resources by the short app ID, not the app name', () => {
    expect(runtimeShortId(id)).toBe('98a530d61b2c');
    const names = runtimeResourceNames(
      { id, networkName: 'pending' },
      'rebroid',
    );
    expect(names).toMatchObject({
      containerName: 'rebroid-runtime-98a530d61b2c',
      networkName: 'rebroid-net-98a530d61b2c',
    });
    expect(names.volumeFor('Work Phone')).toBe(
      'rebroid-data-98a530d61b2c-work-phone',
    );
    expect(names.volumeFor(null)).toBe('rebroid-data-98a530d61b2c');
  });

  it('keeps the prefix the app was created with after the configured prefix changes', () => {
    const names = runtimeResourceNames(
      { id, networkName: 'old-prefix-net-98a530d61b2c' },
      'new-prefix',
    );
    expect(names.networkName).toBe('old-prefix-net-98a530d61b2c');
    expect(names.volumeFor('default')).toBe(
      'old-prefix-data-98a530d61b2c-default',
    );
  });

  it('keeps the original names of apps created before ID-based names', () => {
    const names = runtimeResourceNames(
      { id, networkName: 'rebroid-net-signal-android-98a530d6' },
      'rebroid',
    );
    expect(names.containerName).toBe('rebroid-runtime-signal-android-98a530d6');
    expect(names.volumeFor('default')).toBe(
      'rebroid-data-signal-android-default-98a530d6',
    );
  });
});
