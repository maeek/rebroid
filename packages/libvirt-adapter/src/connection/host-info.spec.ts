import { describe, it, expect } from 'vitest';
import {
  formatLibvirtVersion,
  kvmAvailable,
  productionVersionPolicy,
  versionGate,
} from './host-info';
import { reconnectDelayMs } from './backoff';

const reading = (libvirtVersion: number, hypervisorVersion: number) => ({
  libvirtVersion,
  hypervisorVersion,
  info: {
    hostname: 'h',
    libvirtVersion: formatLibvirtVersion(libvirtVersion),
    qemuVersion: formatLibvirtVersion(hypervisorVersion),
    kvm: true,
  },
});

describe('host info', () => {
  it('formats libvirt version numbers', () => {
    expect(formatLibvirtVersion(12_010_000)).toBe('12.10.0');
    expect(formatLibvirtVersion(8_000_003)).toBe('8.0.3');
  });

  it('finds KVM only when the capabilities offer a kvm domain type', () => {
    expect(kvmAvailable("<guest><domain type='kvm'/></guest>")).toBe(true);
    expect(kvmAvailable('<guest><domain type="kvm"></domain></guest>')).toBe(
      true,
    );
    expect(kvmAvailable("<guest><domain type='qemu'/></guest>")).toBe(false);
    expect(kvmAvailable('<capabilities/>')).toBe(false);
  });

  it('passes libvirt 8.0 with QEMU 6.2 and names the failing component below that', () => {
    expect(
      versionGate(reading(8_000_000, 6_002_000), productionVersionPolicy),
    ).toBeNull();
    expect(
      versionGate(reading(7_999_999, 9_000_000), productionVersionPolicy),
    ).toMatchObject({
      code: 'version-unsupported',
      message: expect.stringContaining('libvirt'),
    });
    expect(
      versionGate(reading(9_000_000, 6_001_999), productionVersionPolicy),
    ).toMatchObject({ message: expect.stringContaining('QEMU') });
  });

  it('skips the hypervisor floor only when the policy says so', () => {
    expect(
      versionGate(reading(12_000_000, 2_000), {
        libvirt: 8_000_000,
        hypervisor: null,
      }),
    ).toBeNull();
  });
});

describe('reconnect delay', () => {
  it('doubles from 1 s to 30 s', () => {
    const steps = [0, 1, 2, 3, 4, 5, 6, 20].map((attempt) =>
      reconnectDelayMs(attempt, () => 0.5),
    );
    expect(steps).toEqual([
      1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000,
    ]);
  });

  it('spreads by up to 20 percent and stays within 1 s to 30 s', () => {
    expect(reconnectDelayMs(3, () => 0)).toBe(6_400);
    expect(reconnectDelayMs(3, () => 0.999)).toBeGreaterThan(9_500);
    expect(reconnectDelayMs(0, () => 0)).toBe(1_000);
    expect(reconnectDelayMs(10, () => 0.999)).toBe(30_000);
  });
});
