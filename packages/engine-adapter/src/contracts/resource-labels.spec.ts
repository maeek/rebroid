import { describe, it, expect } from 'vitest';
import { belongsTo, isRuntimeOf, managedOwnerOf } from './resource-labels';

const oldDevice = {
  'com.rebroid.managed': 'true',
  'com.rebroid.application-id': 'app-1',
  'com.rebroid.component': 'runtime',
};
const oldSidecar = {
  'com.rebroid.managed': 'true',
  'com.rebroid.application-id': 'platform',
  'com.rebroid.component': 'display-sidecar',
};
const ofKind = (kind: string) => ({ ...oldDevice, 'com.rebroid.kind': kind });

describe('managedOwnerOf', () => {
  it.each([
    ['no labels', undefined, null],
    ['empty labels', {}, null],
    [
      'a device from before the kind label',
      oldDevice,
      { kind: 'android', id: 'app-1' },
    ],
    ['a labelled device', ofKind('android'), { kind: 'android', id: 'app-1' }],
    [
      'a display sidecar from before the kind label',
      oldSidecar,
      { kind: 'platform', id: 'platform' },
    ],
    ['a blank kind', ofKind('  '), { kind: 'android', id: 'app-1' }],
    [
      'a kind with spaces around it',
      ofKind(' container-workspace '),
      { kind: 'container-workspace', id: 'app-1' },
    ],
    [
      'a resource Rebroid does not manage',
      { ...oldDevice, 'com.rebroid.managed': 'false' },
      null,
    ],
    [
      'a managed resource without a machine',
      { ...oldDevice, 'com.rebroid.application-id': '' },
      null,
    ],
    [
      "an image's runtime kind",
      { ...oldDevice, 'com.rebroid.runtime.kind': 'redroid' },
      { kind: 'android', id: 'app-1' },
    ],
  ])('reads %s', (_case, labels, owner) => {
    expect(managedOwnerOf(labels)).toEqual(owner);
  });
});

describe('ownership checks', () => {
  const device = { kind: 'android', id: 'app-1' };

  it('match the kind and the id', () => {
    expect(belongsTo(oldDevice, device)).toBe(true);
    expect(belongsTo(ofKind('container-workspace'), device)).toBe(false);
    expect(belongsTo(oldDevice, { ...device, id: 'app-2' })).toBe(false);
    expect(belongsTo(null, device)).toBe(false);
  });

  it('accept only the runtime container as a runtime', () => {
    expect(isRuntimeOf(oldDevice, device)).toBe(true);
    expect(
      isRuntimeOf({ ...oldDevice, 'com.rebroid.component': 'volume' }, device),
    ).toBe(false);
    expect(isRuntimeOf(ofKind('container-workspace'), device)).toBe(false);
  });
});
