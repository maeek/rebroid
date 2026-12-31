import { describe, it, expect } from 'vitest';
import { isTransientAdbConnectionError } from './adb-connection-errors';

describe(isTransientAdbConnectionError.name, () => {
  it('detects transient adb connection failures case-insensitively', () => {
    expect(isTransientAdbConnectionError('FAILED TO CONNECT to device')).toBe(
      true,
    );
    expect(
      isTransientAdbConnectionError('unable to connect to 10.1.0.3:5555'),
    ).toBe(true);
    expect(isTransientAdbConnectionError('device offline')).toBe(true);
    expect(
      isTransientAdbConnectionError('permanent authentication failure'),
    ).toBe(false);
  });
});
