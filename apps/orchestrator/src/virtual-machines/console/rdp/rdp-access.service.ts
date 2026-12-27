import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type {
  ChooseRdpSignIn,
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
  OfferedIdentities,
  ServerIdentity,
} from '../../../console-sessions/server-identity';
import type { FeatureFlagKey } from '../../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import {
  type OpenedSignIn,
  SAVED_SIGN_INS,
  type SavedSignInsPort,
  type SignInConnection,
} from '../../../saved-sign-ins/contracts/saved-sign-ins.port';
import {
  STREAM_RELAY,
  type StreamRelayPort,
} from '../../../stream-relay/contracts/stream-relay.port';
import { InventoryReadModel } from '../../inventory/inventory-read-model.service';
import { MachineMetadataService } from '../../metadata/machine-metadata.service';
import type { Caller } from '../../scope/caller';
import { consoleTargetKeyOf } from '../sessions/console-session';

/** Saved sign-ins belong to this feature. RDP of a machine works without it, and asks for the sign-in then. */
const signInsFeature = 'feature.remote-desktops' satisfies FeatureFlagKey;

const rdpPort = 3389;

/** What the saved sign-ins call RDP of a machine. No linked remote desktop has such an id. */
export const rdpSignInIdOf = ({ hostId, uuid }: MachineRef) =>
  `rdp:${hostId}/${uuid.toLowerCase()}`;

type AddressListener = (ref: MachineRef) => void;

/**
 * Whether Remote Desktop of a machine's guest can be reached, which
 * certificate its server is trusted with, and which saved sign-in each account
 * uses there.
 */
@Injectable()
export class RdpAccessService {
  /** The certificates that were refused, by machine. */
  private readonly offers = new OfferedIdentities();
  private readonly addressListeners = new Set<AddressListener>();

  constructor(
    private readonly model: InventoryReadModel,
    private readonly metadata: MachineMetadataService,
    @Inject(LIBVIRT_MACHINE_INSIGHTS)
    private readonly insights: LibvirtMachineInsightsPort,
    @Inject(STREAM_RELAY) private readonly relay: StreamRelayPort,
    @Inject(SAVED_SIGN_INS) private readonly signIns: SavedSignInsPort,
    private readonly features: FeatureFlagsService,
  ) {}

  /** Calls the listener when RDP of a machine leads somewhere else. Returns the way to stop. */
  subscribe(listener: AddressListener): () => void {
    this.addressListeners.add(listener);
    return () => this.addressListeners.delete(listener);
  }

  /** `NotFound` when the machine is outside the caller's scope, as when it does not exist. */
  async info(caller: Caller, ref: MachineRef): Promise<MachineRdpInfo> {
    this.assertVisible(caller, ref);
    const known = {
      storedAddress: this.storedAddressOf(ref),
      certificate: await this.certificateOf(ref),
      signInId: await this.signInIdOf(caller, ref),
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
    return (
      this.storedAddressOf(ref) !== null ||
      (await this.findsAddress(caller, ref, signal))
    );
  }

  /** Whether the machine's host finds an address of the guest, whatever was entered. */
  async findsAddress(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<boolean> {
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

  /** Sets that address. For `all` only. Another one can be another computer: no sign-in that was chosen before is used there, and its sessions end. */
  async setAddress(
    caller: Caller,
    ref: MachineRef,
    address: string | null,
  ): Promise<string | null> {
    const before = this.storedAddressOf(ref);
    const saved = await this.metadata.setRdpAddress(caller, ref, address);
    if (saved !== before)
      for (const listener of this.addressListeners) listener(ref);
    return saved;
  }

  // ---- the caller's sign-in ----

  /** The saved sign-in that the caller uses here. Null without one, and while they are turned off. */
  async openSignIn(
    { userId }: Caller,
    ref: MachineRef,
  ): Promise<OpenedSignIn | null> {
    return this.features.isEnabled(signInsFeature)
      ? this.signIns.open(userId, this.signInConnectionOf(ref))
      : null;
  }

  /** Uses this saved sign-in here from now on, or none. It has to be one of the caller's. */
  async chooseSignIn(
    caller: Caller,
    ref: MachineRef,
    { address, signInId }: ChooseRdpSignIn,
  ): Promise<string | null> {
    this.assertVisible(caller, ref);
    const connection = this.signInConnectionOf(ref);
    // Somebody entered another address since the caller looked.
    if (connection.host !== address) {
      throw new ConflictException(
        errorBody(
          'rdp_address_changed',
          'The address of the machine has changed.',
          { statusCode: 409 },
        ),
      );
    }
    await this.signIns.use(caller.userId, connection, signInId);
    return signInId;
  }

  private async signInIdOf(
    { userId }: Caller,
    ref: MachineRef,
  ): Promise<string | null> {
    if (!this.features.isEnabled(signInsFeature)) return null;
    const used = await this.signIns.usedAt(userId, [
      this.signInConnectionOf(ref),
    ]);
    return used.get(rdpSignInIdOf(ref)) ?? null;
  }

  private signInConnectionOf(ref: MachineRef): SignInConnection {
    return {
      id: rdpSignInIdOf(ref),
      protocol: 'rdp',
      host: this.storedAddressOf(ref),
      port: rdpPort,
      options: null,
    };
  }

  // ---- the guest's certificate ----

  /** What sessions check the guest's certificate with. */
  identityOf(ref: MachineRef): ServerIdentity {
    return new ServerIdentity(this.offers, consoleTargetKeyOf(ref), {
      read: () => this.metadata.rdpOf(ref).certificate,
      pinIfNone: (fingerprint) =>
        this.metadata.pinRdpCertificate(ref, fingerprint),
      trust: (fingerprint) =>
        this.metadata.trustRdpCertificate(ref, fingerprint),
    });
  }

  /** Trusts a certificate that the guest offered in the last minutes, and no other. */
  async trustCertificate(
    caller: Caller,
    ref: MachineRef,
    fingerprint: string,
  ): Promise<MachineRdpCertificate> {
    this.assertVisible(caller, ref);
    if (!(await this.identityOf(ref).trust(fingerprint))) {
      throw new ConflictException(
        errorBody(
          'rdp_certificate_not_offered',
          'The machine has not offered this certificate recently.',
          { statusCode: 409 },
        ),
      );
    }
    return this.certificateOf(ref);
  }

  private async certificateOf(ref: MachineRef): Promise<MachineRdpCertificate> {
    const { pinned, offered } = await this.identityOf(ref).view();
    if (offered !== null) return { state: 'changed', pinned, offered };
    return {
      state: pinned === null ? 'none' : 'pinned',
      pinned,
      offered: null,
    };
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
