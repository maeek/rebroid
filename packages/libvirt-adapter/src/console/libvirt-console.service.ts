import { addAbortSignal, type Duplex, type Readable } from 'node:stream';
import {
  DomainXMLFlags,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import {
  withContinuousUpdates,
  type OpenPictures,
  type OpenSound,
} from '@rebroid/rfb';
import { withDeadline } from '../connection/abortable';
import {
  findGuestAddresses,
  type FoundGuest,
} from '../guest/find-guest-addresses';
import { isGuestAddressFor } from '../guest/guest-address';
import {
  guestUnreachable,
  isGuestUnreachable,
  rdpFailureOf,
  type GuestSockets,
} from '../guest/guest-sockets';
import { adapterLogger } from '../log';
import type { HostCalls } from '../connection/host-call';
import { libvirtErrorKind } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import {
  RDP_PORT,
  type LibvirtConsolePort,
  type ConsoleSetupResult,
  type MachineConsoleInfo,
  type MachineRun,
  type MachineScreenshot,
  type OpenedGuest,
  type OpenedVnc,
} from '../contracts/libvirt-console.port';
import type {
  HostInfo,
  HostState,
  MachineRef,
} from '../contracts/libvirt-host';
import { domainXml, readDomainXml } from '../inventory/domain-xml';
import { machineStateOf } from '../inventory/machine-state';
import { parseUuid, subjectOf, uuidBytes } from '../inventory/uuid';
import { authenticateVnc } from './vnc-security';
import { XmlParseError } from '../xml/xml-document';
import { deriveConsoleInfo, vdagentSupported } from './console-info';
import {
  editConsoleXml,
  takeClipboardXml,
  type ConsoleSetupEdit,
} from './console-setup-xml';
import type { ConsoleSockets } from './console-sockets';
import { readConsoleXml, type ConsoleXmlFacts } from './console-xml';
import type { ScreenEncoder } from './screen-encoder';
import type { SoundEncoder } from './sound-encoder';
import { MAX_PICTURE_BYTES, previewOf, type ShrinkPng } from './screen-picture';

const logger = adapterLogger('LibvirtConsole');

/** How many addresses of a guest are tried, one after another, and for how long in all. */
const MAX_GUEST_ADDRESSES = 3;
const GUEST_SEARCH_DEADLINE_MS = 12_000;

/** What one read learned about a machine's run and definition. */
interface ConsoleRead {
  /** libvirt's id of the run; null when the machine is shut off. */
  domainId: number | null;
  live: ConsoleXmlFacts;
  /** Null when the machine is shut off or its next-start definition cannot be read. */
  inactive: ConsoleXmlFacts | null;
}

const runIdOf = (dom: NonnullDomain): number | null =>
  dom.id >= 0 ? dom.id : null;

const collect = async (stream: Readable): Promise<Buffer> => {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    length += chunk.length;
    if (length > MAX_PICTURE_BYTES)
      throw new LibvirtAdapterError('Unsupported');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
};

const parseOrFail = (xml: string): ConsoleXmlFacts => {
  try {
    return readConsoleXml(xml);
  } catch (error) {
    if (!(error instanceof XmlParseError)) throw error;
    // The XML holds the VNC password: the parser's text is not logged.
    logger.warn("A machine's XML could not be read.");
    throw new LibvirtAdapterError('Failed');
  }
};

/**
 * `LibvirtConsolePort` on the host's lanes. Reading uses the live XML with libvirt's secure flag (the only way to see a VNC password) and,
 * for a running machine, the inactive XML for `restart-required`. The socket
 * path always comes from the live XML, never from a guess.
 */
export class LibvirtConsoleService implements LibvirtConsolePort {
  constructor(
    private readonly host: HostCalls,
    private readonly hostState: () => HostState,
    private readonly sockets: ConsoleSockets,
    private readonly guestSockets?: GuestSockets,
    private readonly shrinkPng?: ShrinkPng,
    private readonly screenEncoder?: ScreenEncoder,
    private readonly soundEncoder?: SoundEncoder,
  ) {}

  async getConsoleInfo(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineConsoleInfo> {
    const uuid = uuidBytes(ref.uuid);
    const read = await this.host.call(
      { procedure: 'domainGetXmlDesc', lane: 'read', signal },
      (client, callSignal) =>
        this.read(client, callSignal, uuid, {
          withInactive: true,
          bracket: true,
        }),
    );
    return deriveConsoleInfo({
      ref,
      domainId: read.domainId,
      live: read.live,
      inactive: read.inactive,
      // The call succeeded, so the host was connected.
      host: this.hostInfo(),
      reaches: (path) => this.sockets.reaches(path),
    });
  }

  async getRun(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineRun | null> {
    const uuid = parseUuid(ref.uuid);
    if (!uuid) return null;
    try {
      return await this.host.call(
        { procedure: 'domainGetState', lane: 'read', signal },
        async (client, callSignal) => {
          const options = { signal: callSignal };
          const { dom } = await client.domainLookupByUuid({ uuid }, options);
          const { state } = await client.domainGetState(
            { dom, flags: 0 },
            options,
          );
          return {
            runId: runIdOf(dom),
            state: machineStateOf(state, 0).state,
          };
        },
      );
    } catch (error) {
      if (error instanceof LibvirtAdapterError && error.kind === 'NotFound') {
        return null;
      }
      throw error;
    }
  }

  async screenshot(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineScreenshot> {
    const uuid = uuidBytes(ref.uuid);
    const picture = await this.host.call(
      {
        procedure: 'domainScreenshot',
        lane: 'slow',
        subject: subjectOf(ref.uuid),
        signal,
      },
      async (client, callSignal) => {
        const { dom } = await client.domainLookupByUuid(
          { uuid },
          { signal: callSignal },
        );
        if (dom.id < 0) throw new LibvirtAdapterError('InvalidState');
        // Its reader never falls behind, so it does not pause the other calls.
        const { stream } = await client.domainScreenshot(
          { dom, screen: 0, flags: 0 },
          { signal: callSignal, allowSharedConnection: true },
        );
        return collect(addAbortSignal(callSignal, stream));
      },
    );
    return previewOf(picture, this.shrinkPng);
  }

  setUpConsole(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<ConsoleSetupResult> {
    return this.editDefinition(
      ref,
      (xml) => editConsoleXml(xml, this.hostInfo()),
      signal,
    );
  }

  async takeClipboard(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<ConsoleSetupResult> {
    const { libvirtVersion, qemuVersion } = this.hostInfo();
    if (!vdagentSupported(libvirtVersion, qemuVersion))
      throw new LibvirtAdapterError('Unsupported');
    return this.editDefinition(ref, takeClipboardXml, signal);
  }

  /** Edits the stored definition, which a running machine gets at its next start. */
  private async editDefinition(
    ref: MachineRef,
    change: (xml: string) => ConsoleSetupEdit,
    signal?: AbortSignal,
  ): Promise<ConsoleSetupResult> {
    const uuid = uuidBytes(ref.uuid);
    return this.host.call(
      {
        procedure: 'domainDefineXmlFlags',
        lane: 'change',
        subject: subjectOf(ref.uuid),
        signal,
      },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const { dom } = await client.domainLookupByUuid({ uuid }, options);
        // A transient machine has no stored definition to edit.
        const { persistent } = await client.domainIsPersistent(
          { dom },
          options,
        );
        if (persistent === 0) throw new LibvirtAdapterError('Unsupported');
        const xml = await domainXml(
          client,
          { dom, flags: DomainXMLFlags.INACTIVE | DomainXMLFlags.SECURE },
          callSignal,
        );
        const edit = this.edit(xml, change);
        if (edit.changed) {
          await client.domainDefineXmlFlags(
            { xml: edit.xml, flags: 0 },
            options,
          );
          return { appliesAt: 'next-start' };
        }
        if (dom.id < 0) return { appliesAt: 'already' };
        // The stored definition is set up; the running machine may not be.
        const live = await domainXml(
          client,
          { dom, flags: DomainXMLFlags.SECURE },
          callSignal,
        );
        return {
          appliesAt: this.edit(live, change).changed ? 'next-start' : 'already',
        };
      },
    );
  }

  private edit(xml: string, change: (xml: string) => ConsoleSetupEdit) {
    try {
      return change(xml);
    } catch (error) {
      if (!(error instanceof XmlParseError)) throw error;
      logger.warn("A machine's XML could not be edited.");
      throw new LibvirtAdapterError('Failed');
    }
  }

  async openVnc(
    ref: MachineRef,
    runId: number,
    signal?: AbortSignal,
  ): Promise<OpenedVnc> {
    const uuid = uuidBytes(ref.uuid);
    const read = await this.host.call(
      { procedure: 'domainGetXmlDesc', lane: 'read', signal },
      (client, callSignal) =>
        this.read(client, callSignal, uuid, {
          withInactive: false,
          bracket: false,
        }),
    );
    if (read.domainId === null || read.domainId !== runId) {
      throw new LibvirtAdapterError('InvalidState');
    }
    const vnc = read.live.vnc;
    if (!vnc || vnc.listen !== 'socket' || vnc.socketPath === null) {
      throw new LibvirtAdapterError('InvalidState');
    }
    const { socketPath, password } = vnc;
    if (!this.sockets.reaches(socketPath)) {
      throw new LibvirtAdapterError('Unsupported');
    }
    const connect = async (within?: AbortSignal) => {
      const stream = await this.sockets.open(socketPath, within);
      try {
        // A socket at a fixed path could belong to the next run: confirm this one still runs.
        await this.confirmRun(ref, uuid, runId, within);
      } catch (error) {
        stream.destroy();
        throw error;
      }
      await authenticateVnc(stream, password, ref.hostId, within);
      return stream;
    };
    const encoder = this.screenEncoder;
    const openPictures: OpenPictures | undefined =
      encoder && ((events) => encoder.open(() => connect(), events));
    const sound = read.live.sound ? this.soundEncoder : undefined;
    const openSound: OpenSound | undefined =
      sound && ((events) => sound.open(() => connect(), events));
    return {
      // Beside QEMU: on a host with an agent, the way from here to Rebroid counts too.
      stream: withContinuousUpdates(await connect(signal), {
        isQemu: true,
        openPictures,
        openSound,
      }),
      transport: this.sockets.transport,
    };
  }

  async openRdp(
    ref: MachineRef,
    runId: number,
    address: string | null,
    signal?: AbortSignal,
  ): Promise<OpenedGuest> {
    try {
      return await this.openPort(ref, runId, RDP_PORT, address, signal);
    } catch (error) {
      throw rdpFailureOf(error);
    }
  }

  openGuest(
    ref: MachineRef,
    runId: number,
    port: number,
    signal?: AbortSignal,
  ): Promise<OpenedGuest> {
    return this.openPort(ref, runId, port, null, signal);
  }

  /** `port` of the guest, at `address` or else at one the host finds. */
  private async openPort(
    ref: MachineRef,
    runId: number,
    port: number,
    address: string | null,
    signal?: AbortSignal,
  ): Promise<OpenedGuest> {
    const sockets = this.guestSockets;
    if (!sockets) throw new LibvirtAdapterError('Unsupported');
    const uuid = uuidBytes(ref.uuid);
    await this.confirmRun(ref, uuid, runId, signal);
    const found =
      address === null
        ? await findGuestAddresses(this.host, ref, signal)
        : null;
    const addresses = (found?.addresses ?? [address ?? '']).filter((each) =>
      isGuestAddressFor(port, each),
    );
    if (addresses.length === 0) {
      throw new LibvirtAdapterError(
        'NotFound',
        undefined,
        'guest_address_unknown',
      );
    }
    const stream = await this.dialGuest(
      sockets,
      addresses.slice(0, MAX_GUEST_ADDRESSES),
      port,
      // On its own port RDP is all that a made-up address can lead to.
      port === RDP_PORT ? undefined : found?.isPlacedAt,
      signal,
    );
    try {
      // The address could belong to another machine by now: confirm this run still has it.
      await this.confirmRun(ref, uuid, runId, signal);
    } catch (error) {
      stream.destroy();
      throw error;
    }
    if (stream.destroyed) throw guestUnreachable();
    return { stream, transport: sockets.transport };
  }

  /** The first of `addresses` that answers on `port` and is the guest's, as far as `isPlacedAt` can tell. */
  private dialGuest(
    sockets: GuestSockets,
    addresses: readonly string[],
    port: number,
    isPlacedAt: FoundGuest['isPlacedAt'] | undefined,
    signal?: AbortSignal,
  ): Promise<Duplex> {
    return withDeadline(
      GUEST_SEARCH_DEADLINE_MS,
      guestUnreachable(),
      signal,
      async (within) => {
        for (const address of addresses) {
          let stream: Duplex | undefined;
          try {
            stream = await sockets.open(address, port, within);
            // The guest can end the connection before the caller listens to it.
            stream.on('error', () => undefined);
            if (!isPlacedAt || (await isPlacedAt(address, within)))
              return stream;
            throw guestUnreachable();
          } catch (error) {
            stream?.destroy();
            signal?.throwIfAborted();
            if (!isGuestUnreachable(error)) throw error;
          }
        }
        throw guestUnreachable();
      },
    );
  }

  private async confirmRun(
    ref: MachineRef,
    uuid: Uint8Array,
    runId: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const current = await this.host.call(
      { procedure: 'domainLookupByUuid', lane: 'read', signal },
      async (client, callSignal) =>
        runIdOf(
          (await client.domainLookupByUuid({ uuid }, { signal: callSignal }))
            .dom,
        ),
    );
    if (current !== runId) throw new LibvirtAdapterError('InvalidState');
  }

  /**
   * One read: the run's id and the XML. The domain is looked up before
   * and after the XML read (`bracket`); libvirt never reuses an id, so equal
   * ids mean the XML belongs to that run. `openVnc` skips the second lookup:
   * its `confirmRun` after the socket opens brackets the XML read as well.
   */
  private async read(
    client: LibvirtClient,
    signal: AbortSignal,
    uuid: Uint8Array,
    reading: { withInactive: boolean; bracket: boolean },
  ): Promise<ConsoleRead> {
    const options = { signal };
    const { dom } = await client.domainLookupByUuid({ uuid }, options);
    // Both reads go out together: they are one round trip to the host.
    const [xml, inactiveXml] = await Promise.all([
      readDomainXml(client, { dom, flags: DomainXMLFlags.SECURE }, signal),
      reading.withInactive && dom.id >= 0
        ? this.readInactive(client, dom, signal)
        : null,
    ]);
    if (reading.bracket) {
      const again = await client.domainLookupByUuid({ uuid }, options);
      if (again.dom.id !== dom.id) {
        throw new LibvirtAdapterError('InvalidState');
      }
    }
    return {
      domainId: runIdOf(dom),
      live: parseOrFail(xml),
      inactive: inactiveXml === null ? null : parseOrFail(inactiveXml),
    };
  }

  private async readInactive(
    client: LibvirtClient,
    dom: NonnullDomain,
    signal: AbortSignal,
  ): Promise<string | null> {
    try {
      return await readDomainXml(
        client,
        { dom, flags: DomainXMLFlags.INACTIVE },
        signal,
      );
    } catch (error) {
      // A machine without a stored definition has nothing to restart into.
      const kind = libvirtErrorKind(error);
      if (kind === 'InvalidState' || kind === 'Unsupported') return null;
      throw error;
    }
  }

  private hostInfo(): HostInfo {
    const state = this.hostState();
    if (state.state !== 'connected') {
      throw new LibvirtAdapterError('HostUnavailable');
    }
    return state.info;
  }
}
