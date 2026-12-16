import type { LibvirtClient } from '@rebroid/libvirt-rpc';
import type { HostInfo, SafeReason } from '../contracts/libvirt-host';
import { safeReason } from './host-reasons';

/** libvirt 8.0 and QEMU 6.2 are the floor (Ubuntu 22.04 LTS). */
export const MINIMUM_LIBVIRT_VERSION = 8_000_000;
const MINIMUM_QEMU_VERSION = 6_002_000;

/** libvirt packs a version as `major * 1_000_000 + minor * 1_000 + release`. */
export const formatLibvirtVersion = (version: number): string =>
  `${Math.floor(version / 1_000_000)}.${Math.floor((version % 1_000_000) / 1_000)}.${version % 1_000}`;

/** KVM is usable when the capabilities offer a `kvm` guest domain type. */
export const kvmAvailable = (capabilitiesXml: string): boolean =>
  /<domain\s+type\s*=\s*['"]kvm['"]/.test(capabilitiesXml);

export interface HostInfoReading {
  info: HostInfo;
  libvirtVersion: number;
  hypervisorVersion: number;
}

/** Reads what the version gate and the host details need, on the event connection. */
export const readHostInfo = async (
  client: LibvirtClient,
  signal: AbortSignal,
): Promise<HostInfoReading> => {
  const [hostname, version, capabilities] = await Promise.all([
    client.connectGetHostname({ signal }),
    client.connectGetVersion({ signal }),
    client.connectGetCapabilities({ signal }),
  ]);
  const hypervisorVersion = Number(version.hvVer);
  return {
    libvirtVersion: client.libVersion,
    hypervisorVersion,
    info: {
      hostname: hostname.hostname,
      libvirtVersion: formatLibvirtVersion(client.libVersion),
      qemuVersion: formatLibvirtVersion(hypervisorVersion),
      kvm: kvmAvailable(capabilities.capabilities),
    },
  };
};

export interface VersionPolicy {
  libvirt: number;
  /**
   * The hypervisor floor, or null to skip it. Only the test-only TCP
   * transport skips it, because `test:///default` reports the test driver's
   * version, not QEMU's.
   */
  hypervisor: number | null;
}

export const productionVersionPolicy: VersionPolicy = {
  libvirt: MINIMUM_LIBVIRT_VERSION,
  hypervisor: MINIMUM_QEMU_VERSION,
};

/** Null when the host is new enough, else why it is `unsupported`. */
export const versionGate = (
  reading: Pick<
    HostInfoReading,
    'libvirtVersion' | 'hypervisorVersion' | 'info'
  >,
  policy: VersionPolicy,
): SafeReason | null => {
  if (reading.libvirtVersion < policy.libvirt) {
    return safeReason(
      'version-unsupported',
      `libvirt ${reading.info.libvirtVersion} is older than the required ${formatLibvirtVersion(policy.libvirt)}.`,
    );
  }
  if (
    policy.hypervisor !== null &&
    reading.hypervisorVersion < policy.hypervisor
  ) {
    return safeReason(
      'version-unsupported',
      `QEMU ${reading.info.qemuVersion} is older than the required ${formatLibvirtVersion(policy.hypervisor)}.`,
    );
  }
  return null;
};
