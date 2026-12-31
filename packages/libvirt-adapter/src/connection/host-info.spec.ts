import { describe, it, expect } from 'vitest';
import { kvmAvailable } from './host-info';
import { reconnectDelayMs } from './backoff';

describe('host info', () => {
  it('finds KVM only when the capabilities offer a kvm domain type', () => {
    expect(kvmAvailable("<guest><domain type='kvm'/></guest>")).toBe(true);
    expect(kvmAvailable('<guest><domain type="kvm"></domain></guest>')).toBe(
      true,
    );
    expect(kvmAvailable("<guest><domain type='qemu'/></guest>")).toBe(false);
    expect(kvmAvailable('<capabilities/>')).toBe(false);
  });
});

describe('reconnect delay', () => {
  it('spreads by up to 20 percent and stays within 1 s to 30 s', () => {
    expect(reconnectDelayMs(3, () => 0)).toBe(6_400);
    expect(reconnectDelayMs(3, () => 0.999)).toBeGreaterThan(9_500);
    expect(reconnectDelayMs(0, () => 0)).toBe(1_000);
    expect(reconnectDelayMs(10, () => 0.999)).toBe(30_000);
  });
});
