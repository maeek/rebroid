import {
  DomainGuestInfoTypes,
  DomainInterfaceAddressesSource,
  DomainMessageType,
  DomainXMLFlags,
  ErrorNumber,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import pLimit from 'p-limit';
import { adapterLogger } from '../log';
import type { HostCalls } from '../connection/host-call';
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
import { readDomainXml } from '../inventory/domain-xml';
import { domainHandle } from '../inventory/handles';
import {
  READ_CONCURRENCY,
  findMachine,
  hasCode,
  optionalRead,
  speculative,
  together,
  xmlReader,
} from '../inventory/read-calls';
import { subjectOf, uuidBytes } from '../inventory/uuid';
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

const logger = adapterLogger('LibvirtMachineInsights');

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
 * `LibvirtMachineInsightsPort` on the host's lanes. Each read asks for the
 * machine and its XML, then for what only a machine in that state can answer;
 * what waits for QEMU or the guest goes to `slow`. Nothing here changes a
 * machine. XML is read without `SECURE`, so console passwords never reach a
 * result.
 */
export class LibvirtMachineInsightsService implements LibvirtMachineInsightsPort {
  constructor(private readonly host: HostCalls) {}

  async pendingChanges(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachinePendingChanges> {
    return this.host.call(
      { procedure: 'domainGetXmlDesc', lane: 'read', signal },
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
    return this.host.call(
      { procedure: 'connectGetDomainCapabilities', lane: 'read', signal },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const uuid = uuidBytes(ref.uuid);
        const dom = domainHandle(uuid);
        const live = speculative(
          readDomainXml(client, { dom, flags: 0 }, callSignal),
        );
        const stored = speculative(
          readDomainXml(
            client,
            { dom, flags: DomainXMLFlags.INACTIVE },
            callSignal,
          ),
        );
        const { persistent } = await findMachine(client, uuid, callSignal);
        const xml = await (persistent ? stored : live);
        const { capabilities } = await client.connectGetDomainCapabilities(
          parsed(() => domainCapabilityArgs(xml)),
          options,
        );
        return parsed(() => compatibilityOf(xml, capabilities));
      },
    );
  }

  async health(ref: MachineRef, signal?: AbortSignal): Promise<MachineHealth> {
    return this.host.call(
      {
        procedure: 'domainGetBlockInfo',
        lane: 'read',
        subject: subjectOf(ref.uuid),
        signal,
      },
      async (client, callSignal, slow) => {
        const options = { signal: callSignal };
        const uuid = uuidBytes(ref.uuid);
        const [{ dom, running, persistent }, xml] = await together([
          findMachine(client, uuid, callSignal),
          readDomainXml(
            client,
            { dom: domainHandle(uuid), flags: 0 },
            callSignal,
          ),
        ]);
        const { devices } = parsed(() => readDefinitionXml(xml));
        const [errors, disks, stats, messages, both] = await together([
          running
            ? optional(() =>
                slow((on, signal) =>
                  on.domainGetDiskErrors(
                    { dom, maxerrors: 64, flags: 0 },
                    { signal },
                  ),
                ),
              )
            : null,
          pLimit(READ_CONCURRENCY).map(
            devices.flatMap((device) =>
              device.kind === 'disk' && typeof device.fields.target === 'string'
                ? [{ fields: device.fields, target: device.fields.target }]
                : [],
            ),
            async ({ fields, target }) => ({
              target,
              device: String(fields.device ?? 'disk'),
              info:
                fields.sourceType === 'none'
                  ? null
                  : await optional(() =>
                      slow((on, signal) =>
                        on.domainGetBlockInfo(
                          { dom, path: target, flags: 0 },
                          { signal },
                        ),
                      ),
                    ),
            }),
          ),
          running
            ? optional(() =>
                slow((on, signal) =>
                  on.domainMemoryStats(
                    { dom, maxStats: MEMORY_STAT_COUNT, flags: 0 },
                    { signal },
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
    return this.host.call(
      {
        procedure: 'domainGetGuestInfo',
        lane: 'read',
        subject: subjectOf(ref.uuid),
        signal,
      },
      async (client, callSignal, slow) => {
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
        const [info, addresses] = await together([
          optional(() =>
            slow((on, signal) =>
              on.domainGetGuestInfo(
                {
                  dom,
                  types:
                    types.OS |
                    types.HOSTNAME |
                    types.TIMEZONE |
                    types.FILESYSTEM,
                  flags: 0,
                },
                { signal },
              ),
            ),
          ),
          together(
            addressSources.map(
              async ([source, code]): Promise<GuestAddressReport> => {
                const args = { dom, source: code, flags: 0 };
                const read = await optional(() =>
                  source === 'agent'
                    ? slow((on, signal) =>
                        on.domainInterfaceAddresses(args, { signal }),
                      )
                    : client.domainInterfaceAddresses(args, options),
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
      readDomainXml(client, { dom, flags: DomainXMLFlags.MIGRATABLE }, signal),
      readDomainXml(client, { dom, flags: DomainXMLFlags.INACTIVE }, signal),
    ]);
    return { running, next };
  }
}
