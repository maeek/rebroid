import { Injectable, Logger } from '@nestjs/common';
import { mapWithConcurrency } from '../../common/map-with-concurrency';
import {
  DomainGuestInfoTypes,
  DomainInterfaceAddressesSource,
  DomainMessageType,
  DomainXMLFlags,
  ErrorNumber,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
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
import { domainHandle } from '../inventory/handles';
import {
  READ_CONCURRENCY,
  findMachine,
  hasCode,
  optionalRead,
  slowCalls,
  speculative,
  together,
  xmlReader,
} from '../inventory/read-calls';
import { uuidBytes } from '../inventory/uuid';
import { domainCapabilityArgs } from '../xml/domain-capabilities';
import { readDefinitionXml } from '../xml/machine-definition-xml';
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

const optional = optionalRead(hasCode(unavailableCodes));

const parsed = xmlReader(logger, "A machine's XML could not be read.");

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

/** The changes between the running configuration and the stored one, with both. */
const driftOf = ({ running, next }: { running: string; next: string }) => ({
  changes: parsed(() => pendingChangesOf(running, next)),
  xml: { running, next },
});

/**
 * `LibvirtMachineInsightsPort` on the host registry's call pool. Each read is
 * one pooled read call of at most two round trips: the machine and its XML,
 * then what only a machine in that state can answer. Nothing here changes a
 * machine. XML is read without `SECURE`, so console passwords never reach a
 * result.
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
        const uuid = uuidBytes(ref.uuid);
        const both = speculative(
          this.bothSides(client, domainHandle(uuid), callSignal),
        );
        const { running, persistent } = await findMachine(
          client,
          uuid,
          callSignal,
        );
        // A machine that is off starts with its stored definition; a transient one has none.
        if (!running || !persistent) return { running, changes: [], xml: null };
        return { running, ...driftOf(await both) };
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
        const options = { signal: callSignal };
        const uuid = uuidBytes(ref.uuid);
        const dom = domainHandle(uuid);
        const live = speculative(
          client.domainGetXmlDesc({ dom, flags: 0 }, options),
        );
        const stored = speculative(
          client.domainGetXmlDesc(
            { dom, flags: DomainXMLFlags.INACTIVE },
            options,
          ),
        );
        const { persistent } = await findMachine(client, uuid, callSignal);
        const { xml } = await (persistent ? stored : live);
        const { capabilities } = await client.connectGetDomainCapabilities(
          parsed(() => domainCapabilityArgs(xml)),
          options,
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
        const uuid = uuidBytes(ref.uuid);
        const [{ dom, running, persistent }, { xml }] = await together([
          findMachine(client, uuid, callSignal),
          client.domainGetXmlDesc(
            { dom: domainHandle(uuid), flags: 0 },
            options,
          ),
        ]);
        const { devices } = parsed(() => readDefinitionXml(xml));
        const slow = slowCalls();
        const [errors, disks, stats, messages, both] = await together([
          running
            ? optional(() =>
                slow(() =>
                  client.domainGetDiskErrors(
                    { dom, maxerrors: 64, flags: 0 },
                    options,
                  ),
                ),
              )
            : null,
          mapWithConcurrency(
            devices.flatMap((device) =>
              device.kind === 'disk' && typeof device.fields.target === 'string'
                ? [{ fields: device.fields, target: device.fields.target }]
                : [],
            ),
            READ_CONCURRENCY,
            async ({ fields, target }) => ({
              target,
              device: String(fields.device ?? 'disk'),
              info:
                fields.sourceType === 'none'
                  ? null
                  : await optional(() =>
                      slow(() =>
                        client.domainGetBlockInfo(
                          { dom, path: target, flags: 0 },
                          options,
                        ),
                      ),
                    ),
            }),
          ),
          running
            ? optional(() =>
                slow(() =>
                  client.domainMemoryStats(
                    { dom, maxStats: MEMORY_STAT_COUNT, flags: 0 },
                    options,
                  ),
                ),
              )
            : null,
          together(
            messageKinds.map(async ([kind, flag]) => {
              const read = await optional(() =>
                client.domainGetMessages({ dom, flags: flag }, options),
              );
              return messagesOf(kind, read?.msgs ?? []);
            }),
          ),
          // A machine that is off starts with its stored definition; a transient one has none.
          running && persistent
            ? this.bothSides(client, dom, callSignal)
            : null,
        ]);
        const errorByDisk = new Map(
          (errors?.errors ?? []).map(({ disk, error }) => [disk, error]),
        );
        return {
          running,
          disks: disks.map(({ target, device, info }): MachineDiskHealth => ({
            target,
            device,
            capacityBytes: info ? Number(info.capacity) : null,
            allocationBytes: info ? Number(info.allocation) : null,
            physicalBytes: info ? Number(info.physical) : null,
            error: diskErrorOf(errorByDisk.get(target) ?? 0),
          })),
          memory: running ? memoryHealthOf(stats?.stats ?? []) : null,
          messages: messages.flat(),
          pendingChanges: both ? driftOf(both).changes.length : 0,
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
        const { dom } = await client.domainLookupByUuid(
          { uuid: uuidBytes(ref.uuid) },
          options,
        );
        const running = dom.id >= 0;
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
        // Four calls: two may wait for a guest agent that does not answer, and
        // the daemon's limit of five per client leaves room for others.
        const [info, addresses] = await together([
          optional(() =>
            client.domainGetGuestInfo(
              {
                dom,
                types:
                  types.OS | types.HOSTNAME | types.TIMEZONE | types.FILESYSTEM,
                flags: 0,
              },
              options,
            ),
          ),
          together(
            addressSources.map(
              async ([source, code]): Promise<GuestAddressReport> => {
                const read = await optional(() =>
                  client.domainInterfaceAddresses(
                    { dom, source: code, flags: 0 },
                    options,
                  ),
                );
                return {
                  source,
                  status: read ? 'ok' : 'unavailable',
                  interfaces: read ? guestInterfacesOf(read.ifaces) : [],
                };
              },
            ),
          ),
        ]);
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
   * The running configuration and the stored one. The running side is read as
   * migratable XML: without what the hypervisor fills in at start (resolved
   * listen addresses, a network's actual interface type, implicit input
   * devices), which is also what discarding the changes stores.
   */
  private async bothSides(
    client: LibvirtClient,
    dom: NonnullDomain,
    signal: AbortSignal,
  ): Promise<{ running: string; next: string }> {
    const [running, next] = await together([
      client.domainGetXmlDesc(
        { dom, flags: DomainXMLFlags.MIGRATABLE },
        { signal },
      ),
      client.domainGetXmlDesc(
        { dom, flags: DomainXMLFlags.INACTIVE },
        { signal },
      ),
    ]);
    return { running: running.xml, next: next.xml };
  }
}
