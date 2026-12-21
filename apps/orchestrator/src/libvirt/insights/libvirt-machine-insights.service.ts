import { Injectable, Logger } from '@nestjs/common';
import {
  DomainGuestInfoTypes,
  DomainInterfaceAddressesSource,
  DomainMessageType,
  DomainXMLFlags,
  ErrorNumber,
  LibvirtError,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { MachineRef } from '../contracts/libvirt-host';
import type {
  GuestAddressReport,
  GuestAddressSource,
  LibvirtMachineInsightsPort,
  MachineCompatibility,
  MachineDiskHealth,
  MachineGuestInfo,
  MachineHealth,
  MachineHealthMessage,
  MachinePendingChanges,
} from '../contracts/libvirt-machine-insights';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { uuidBytes } from '../inventory/uuid';
import { domainCapabilityArgs } from '../xml/domain-capabilities';
import { readDefinitionXml } from '../xml/machine-definition-xml';
import { XmlParseError } from '../xml/xml-document';
import { compatibilityOf } from './compatibility';
import { pendingChangesOf } from './definition-drift';
import { guestFactsOf, guestInterfacesOf } from './guest-info';
import {
  MEMORY_STAT_COUNT,
  diskErrorOf,
  memoryHealthOf,
  messagesOf,
} from './health';

const logger = new Logger('LibvirtMachineInsights');

/** Errors that mean the host cannot answer this question, not that the call failed. */
const unavailableCodes: ReadonlySet<number> = new Set([
  ErrorNumber.ERR_NO_SUPPORT,
  ErrorNumber.ERR_OPERATION_INVALID,
  ErrorNumber.ERR_ARGUMENT_UNSUPPORTED,
  ErrorNumber.ERR_OPERATION_UNSUPPORTED,
  ErrorNumber.ERR_AGENT_UNRESPONSIVE,
  ErrorNumber.ERR_OPERATION_FAILED,
  ErrorNumber.ERR_INVALID_ARG,
]);

/** Runs an optional read; null when the host says it cannot answer it. Other failures still fail the call. */
const optional = async <T>(read: () => Promise<T>): Promise<T | null> => {
  try {
    return await read();
  } catch (error) {
    if (error instanceof LibvirtError && unavailableCodes.has(error.code))
      return null;
    throw error;
  }
};

/** The XML could not be read: its text may hold paths, so it is not logged. */
const parsed = <T>(read: () => T): T => {
  try {
    return read();
  } catch (error) {
    if (!(error instanceof XmlParseError)) throw error;
    logger.warn("A machine's XML could not be read.");
    throw new LibvirtAdapterError('Failed');
  }
};

const addressSources: readonly [GuestAddressSource, number][] = [
  ['agent', DomainInterfaceAddressesSource.AGENT],
  ['lease', DomainInterfaceAddressesSource.LEASE],
  ['arp', DomainInterfaceAddressesSource.ARP],
];

const messageKinds: readonly [MachineHealthMessage['kind'], number][] = [
  ['tainting', DomainMessageType.TAINTING],
  ['deprecation', DomainMessageType.DEPRECATION],
  ['io-error', DomainMessageType.IOERRORS],
];

interface Loaded {
  dom: NonnullDomain;
  running: boolean;
  persistent: boolean;
  /** The public XML the machine runs with, or its stored one while it is off. */
  liveXml: string;
}

/**
 * `LibvirtMachineInsightsPort` on the host registry's call pool. Each read is
 * one pooled read call; nothing here changes a machine. XML is read without
 * `SECURE`, so console passwords never reach a result.
 */
@Injectable()
export class LibvirtMachineInsightsService implements LibvirtMachineInsightsPort {
  constructor(private readonly registry: LibvirtHostRegistry) {}

  async pendingChanges(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachinePendingChanges> {
    return this.registry.call(
      ref.hostId,
      { procedure: 'domainGetXmlDesc', kind: 'read', signal },
      async (client, callSignal) => {
        const loaded = await this.load(client, ref, callSignal);
        const drift = await this.drift(client, loaded, callSignal);
        return {
          running: loaded.running,
          changes: drift?.changes ?? [],
          xml: drift?.xml ?? null,
        };
      },
    );
  }

  async compatibility(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineCompatibility> {
    return this.registry.call(
      ref.hostId,
      { procedure: 'connectGetDomainCapabilities', kind: 'read', signal },
      async (client, callSignal) => {
        const { dom, persistent, liveXml } = await this.load(
          client,
          ref,
          callSignal,
        );
        const xml = persistent
          ? (
              await client.domainGetXmlDesc(
                { dom, flags: DomainXMLFlags.INACTIVE },
                { signal: callSignal },
              )
            ).xml
          : liveXml;
        const { capabilities } = await client.connectGetDomainCapabilities(
          parsed(() => domainCapabilityArgs(xml)),
          { signal: callSignal },
        );
        return parsed(() => compatibilityOf(xml, capabilities));
      },
    );
  }

  async health(ref: MachineRef, signal?: AbortSignal): Promise<MachineHealth> {
    return this.registry.call(
      ref.hostId,
      { procedure: 'domainGetBlockInfo', kind: 'read', signal },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const loaded = await this.load(client, ref, callSignal);
        const { dom, running } = loaded;
        const errors = running
          ? await optional(() =>
              client.domainGetDiskErrors(
                { dom, maxerrors: 64, flags: 0 },
                options,
              ),
            )
          : null;
        const errorByDisk = new Map(
          (errors?.errors ?? []).map(({ disk, error }) => [disk, error]),
        );
        const disks: MachineDiskHealth[] = [];
        for (const device of parsed(() => readDefinitionXml(loaded.liveXml))
          .devices) {
          if (
            device.kind !== 'disk' ||
            typeof device.fields.target !== 'string'
          )
            continue;
          const target = device.fields.target;
          const info =
            device.fields.sourceType === 'none'
              ? null
              : await optional(() =>
                  client.domainGetBlockInfo(
                    { dom, path: target, flags: 0 },
                    options,
                  ),
                );
          disks.push({
            target,
            device: String(device.fields.device ?? 'disk'),
            capacityBytes: info ? Number(info.capacity) : null,
            allocationBytes: info ? Number(info.allocation) : null,
            physicalBytes: info ? Number(info.physical) : null,
            error: diskErrorOf(errorByDisk.get(target) ?? 0),
          });
        }
        const stats = running
          ? await optional(() =>
              client.domainMemoryStats(
                { dom, maxStats: MEMORY_STAT_COUNT, flags: 0 },
                options,
              ),
            )
          : null;
        const messages: MachineHealthMessage[] = [];
        for (const [kind, flag] of messageKinds) {
          const read = await optional(() =>
            client.domainGetMessages({ dom, flags: flag }, options),
          );
          messages.push(...messagesOf(kind, read?.msgs ?? []));
        }
        return {
          running,
          disks,
          memory: running ? memoryHealthOf(stats?.stats ?? []) : null,
          messages,
          pendingChanges:
            (await this.drift(client, loaded, callSignal))?.changes.length ?? 0,
        };
      },
    );
  }

  async guest(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineGuestInfo> {
    return this.registry.call(
      ref.hostId,
      { procedure: 'domainGetGuestInfo', kind: 'read', signal },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const { dom, running } = await this.load(client, ref, callSignal);
        const empty: MachineGuestInfo = {
          running,
          agent: 'unavailable',
          hostname: null,
          os: null,
          timezone: null,
          filesystems: [],
          addresses: [],
          readAtMs: Date.now(),
        };
        if (!running) return empty;
        const types = DomainGuestInfoTypes;
        const info = await optional(() =>
          client.domainGetGuestInfo(
            {
              dom,
              types:
                types.OS | types.HOSTNAME | types.TIMEZONE | types.FILESYSTEM,
              flags: 0,
            },
            options,
          ),
        );
        const addresses: GuestAddressReport[] = [];
        for (const [source, code] of addressSources) {
          const read = await optional(() =>
            client.domainInterfaceAddresses(
              { dom, source: code, flags: 0 },
              options,
            ),
          );
          addresses.push({
            source,
            status: read ? 'ok' : 'unavailable',
            interfaces: read ? guestInterfacesOf(read.ifaces) : [],
          });
        }
        return {
          ...empty,
          ...(info ? guestFactsOf(info.params) : {}),
          agent: info ? 'connected' : 'unavailable',
          addresses,
        };
      },
    );
  }

  /**
   * The running configuration and the stored one, and what differs. The
   * running side is read as migratable XML: without what the hypervisor fills
   * in at start (resolved listen addresses, a network's actual interface type,
   * implicit input devices), which is also what discarding the changes stores.
   */
  private async drift(
    client: LibvirtClient,
    { dom, running, persistent }: Loaded,
    signal: AbortSignal,
  ) {
    // A machine that is off starts with its stored definition; a transient one has none.
    if (!running || !persistent) return null;
    const [{ xml: runningXml }, { xml: nextXml }] = await Promise.all([
      client.domainGetXmlDesc(
        { dom, flags: DomainXMLFlags.MIGRATABLE },
        { signal },
      ),
      client.domainGetXmlDesc(
        { dom, flags: DomainXMLFlags.INACTIVE },
        { signal },
      ),
    ]);
    return {
      changes: parsed(() => pendingChangesOf(runningXml, nextXml)),
      xml: { running: runningXml, next: nextXml },
    };
  }

  private async load(
    client: LibvirtClient,
    ref: MachineRef,
    signal: AbortSignal,
  ): Promise<Loaded> {
    const options = { signal };
    const uuid = uuidBytes(ref.uuid);
    const { dom } = await client.domainLookupByUuid({ uuid }, options);
    const [{ persistent }, { xml }] = await Promise.all([
      client.domainIsPersistent({ dom }, options),
      client.domainGetXmlDesc({ dom, flags: 0 }, options),
    ]);
    return {
      dom,
      running: dom.id >= 0,
      persistent: persistent !== 0,
      liveXml: xml,
    };
  }
}
