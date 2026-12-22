import { Injectable } from '@nestjs/common';
import type { HostId } from '@rebroid/libvirt-adapter/contracts';
import { LibvirtHostsRepository } from '../persistence/libvirt-hosts.repository';

/**
 * The first-connect pin and the keys hosts presented instead of the pinned
 * one. The presented keys are memory only: they are shown to the admin while
 * a host is in `host-key-changed` and forgotten on restart (the next connect
 * attempt finds them again).
 */
@Injectable()
export class HostKeyPins {
  readonly #presented = new Map<HostId, string>();
  /** Pins made since the records were last read. */
  readonly #pinned = new Map<HostId, string>();

  constructor(private readonly repository: LibvirtHostsRepository) {}

  /** Pins `fingerprint` unless one is already pinned; returns the pinned fingerprint. */
  async pin(hostId: HostId, fingerprint: string) {
    const pinned = await this.repository.pinFingerprintIfUnset(
      hostId,
      fingerprint,
    );
    this.#pinned.set(hostId, pinned ?? fingerprint);
    return pinned ?? fingerprint;
  }

  pinnedFingerprint(hostId: HostId): string | null {
    return this.#pinned.get(hostId) ?? null;
  }

  /** Records the key a host presented in place of the pinned one. */
  presented(hostId: HostId, fingerprint: string) {
    this.#presented.set(hostId, fingerprint);
  }

  presentedFingerprint(hostId: HostId): string | null {
    return this.#presented.get(hostId) ?? null;
  }

  forget(hostId: HostId) {
    this.#presented.delete(hostId);
    this.#pinned.delete(hostId);
  }
}
