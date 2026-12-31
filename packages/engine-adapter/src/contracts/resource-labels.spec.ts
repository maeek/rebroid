import { describe, it, expect } from 'vitest';
import { belongsTo, isRuntimeOf } from './resource-labels';

const oldDevice = {
  'com.rebroid.managed': 'true',
  'com.rebroid.application-id': 'app-1',
  'com.rebroid.component': 'runtime',
};
const ofKind = (kind: string) => ({ ...oldDevice, 'com.rebroid.kind': kind });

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
