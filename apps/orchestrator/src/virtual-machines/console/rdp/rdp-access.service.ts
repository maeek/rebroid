import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type {
  MachineRdpCertificate,
  MachineRdpInfo,
} from '@rebroid/core/virtual-machines/console';
import {
  LIBVIRT_MACHINE_INSIGHTS,
  LibvirtAdapterError,
  rdpAddressesOf,
  type LibvirtMachineInsightsPort,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
import { errorBody } from '../../../common/errors/error-body';
import {
  STREAM_RELAY,
  type StreamRelayPort,
} from '../../../stream-relay/contracts/stream-relay.port';
import { InventoryReadModel } from '../../inventory/inventory-read-model.service';
import { MachineMetadataService } from '../../metadata/machine-metadata.service';
import type { Caller } from '../../scope/caller';
import { consoleTargetKeyOf } from '../sessions/console-session';

/** How long a certificate that a guest offered can be trusted by its fingerprint alone. */
const offerMs = 10 * 60_000;

interface CertificateOffer {
  fingerprint: string;
  until: number;
}

/**
 * Whether Remote Desktop of a machine's guest can be reached, and which
 * certificate its server is trusted with. The first certificate that a session
 * uses is remembered. Another one after that opens nothing until a person
 * trusts it, whatever address it came from: a guest can claim an address that
 * is not its own, so only the certificate tells who answered.
 */
@Injectable()
export class RdpAccessService {
  /** The certificates that were refused, by machine. In memory only. */
  private readonly offers = new Map<string, CertificateOffer>();

  constructor(
    private readonly model: InventoryReadModel,
    private readonly metadata: MachineMetadataService,
    @Inject(LIBVIRT_MACHINE_INSIGHTS)
    private readonly insights: LibvirtMachineInsightsPort,
    @Inject(STREAM_RELAY) private readonly relay: StreamRelayPort,
  ) {}

  /** `NotFound` when the machine is outside the caller's scope, as when it does not exist. */
  async info(caller: Caller, ref: MachineRef): Promise<MachineRdpInfo> {
    this.assertVisible(caller, ref);
    const known = {
      storedAddress: this.storedAddressOf(ref),
      certificate: this.certificateOf(ref),
    };
    if (!this.reachesGuestsOf(ref)) {
      return { ...known, state: 'unsupported', addresses: [] };
    }
    const { running, addresses } = await this.findGuest(caller, ref);
    if (!running) return { ...known, state: 'off', addresses };
    const hasAddress = known.storedAddress !== null || addresses.length > 0;
    return {
      ...known,
      state: hasAddress ? 'available' : 'no-address',
      addresses,
    };
  }

  /** Whether there is an address to try. `Unsupported` for a host whose guests Rebroid cannot reach. */
  async hasAddress(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (!this.reachesGuestsOf(ref)) {
      throw new LibvirtAdapterError('Unsupported');
    }
    if (this.storedAddressOf(ref) !== null) return true;
    try {
      const { addresses } = await this.findGuest(caller, ref, signal);
      return addresses.length > 0;
    } catch (error) {
      // A guest agent that hangs held up what the host knows. Opening the session does not wait for it.
      if (error instanceof LibvirtAdapterError && error.kind === 'Timeout') {
        return true;
      }
      throw error;
    }
  }

  /** The address an administrator entered, or null to use what the host finds. */
  storedAddressOf(ref: MachineRef): string | null {
    return this.metadata.rdpOf(ref).address;
  }

  /** Sets that address. For `all` only. */
  setAddress(
    caller: Caller,
    ref: MachineRef,
    address: string | null,
  ): Promise<string | null> {
    return this.metadata.setRdpAddress(caller, ref, address);
  }

  // ---- the guest's certificate ----

  /** Whether a session may use the certificate a guest presents now. One that differs from the trusted one is remembered as offered. */
  accepts(ref: MachineRef, fingerprint: string): boolean {
    const pinned = this.metadata.rdpOf(ref).certificate;
    if (pinned === null) return true;
    const key = consoleTargetKeyOf(ref);
    if (pinned === fingerprint) {
      this.offers.delete(key);
      return true;
    }
    this.remember(key, fingerprint);
    return false;
  }

  /**
   * Remembers the certificate of a session that goes ahead, unless one is
   * trusted already. Returns whether the session's own is the trusted one: two
   * first sessions can meet different ones.
   */
  async pin(ref: MachineRef, fingerprint: string): Promise<boolean> {
    if (await this.metadata.pinRdpCertificate(ref, fingerprint)) return true;
    this.remember(consoleTargetKeyOf(ref), fingerprint);
    return false;
  }

  /** Trusts a certificate that the guest offered in the last minutes, and no other. */
  async trustCertificate(
    caller: Caller,
    ref: MachineRef,
    fingerprint: string,
  ): Promise<MachineRdpCertificate> {
    this.assertVisible(caller, ref);
    if (this.offerOf(ref) !== fingerprint) {
      throw new ConflictException(
        errorBody(
          'rdp_certificate_not_offered',
          'The machine has not offered this certificate recently.',
          { statusCode: 409 },
        ),
      );
    }
    await this.metadata.trustRdpCertificate(ref, fingerprint);
    // The guest may have offered yet another one meanwhile.
    if (this.offerOf(ref) === fingerprint) {
      this.offers.delete(consoleTargetKeyOf(ref));
    }
    return this.certificateOf(ref);
  }

  private certificateOf(ref: MachineRef): MachineRdpCertificate {
    const pinned = this.metadata.rdpOf(ref).certificate;
    const offered = this.offerOf(ref);
    if (offered !== null) return { state: 'changed', pinned, offered };
    return {
      state: pinned === null ? 'none' : 'pinned',
      pinned,
      offered: null,
    };
  }

  private offerOf(ref: MachineRef): string | null {
    const offer = this.offers.get(consoleTargetKeyOf(ref));
    return offer && offer.until > Date.now() ? offer.fingerprint : null;
  }

  private remember(key: string, fingerprint: string) {
    const now = Date.now();
    for (const [machine, { until }] of this.offers) {
      if (until <= now) this.offers.delete(machine);
    }
    this.offers.set(key, { fingerprint, until: now + offerMs });
  }

  // ---- the guest's address ----

  /** Only the relay reaches the guests of Rebroid's own host. The other hosts have an agent or SSH there. */
  private reachesGuestsOf({ hostId }: MachineRef): boolean {
    return (
      this.model.hostStatus(hostId).kind !== 'local' || this.relay.installed
    );
  }

  /**
   * What `openRdp` would look at: only addresses on the machine's own network
   * interfaces. A guest agent also reports what exists inside the guest alone.
   */
  private async findGuest(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ) {
    const [{ running, addresses }, { machine }] = await Promise.all([
      this.insights.guest(ref, signal),
      this.model.getMachine(caller, ref, signal),
    ]);
    const macs = new Set(
      machine.interfaces.map(({ mac }) => mac.toLowerCase()),
    );
    const reports = addresses.map((report) => ({
      ...report,
      interfaces: report.interfaces.filter(
        ({ mac }) => mac !== null && macs.has(mac),
      ),
    }));
    return { running, addresses: running ? rdpAddressesOf(reports) : [] };
  }

  private assertVisible(caller: Caller, ref: MachineRef) {
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
  }
}
