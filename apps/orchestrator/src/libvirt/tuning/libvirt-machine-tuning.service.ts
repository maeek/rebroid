import { Injectable, Logger } from '@nestjs/common';
import { mapWithConcurrency } from '../../common/map-with-concurrency';
import {
  DomainModificationImpact,
  DomainVcpuFlags,
  DomainXMLFlags,
  ErrorNumber,
  LibvirtError,
  UnknownProcedureError,
  VcpuState,
  type LibvirtClient,
  type NonnullDomain,
  type TypedParam,
} from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { MachineRef } from '../contracts/libvirt-host';
import {
  MachineTuningInputError,
  type BlockIoTuneChange,
  type DiskTuning,
  type HostHugePages,
  type HostNumaCell,
  type HostTuningFacts,
  type InterfaceBandwidthChange,
  type InterfaceTuning,
  type IothreadPin,
  type LibvirtMachineTuningPort,
  type LifecycleAction,
  type LifecycleEvent,
  type MachineScheduler,
  type MachineTuning,
  type MemoryLimits,
  type NumaTuningChange,
  type SchedulerParameters,
  type TuningPair,
  type TuningScope,
  type VcpuCounts,
  type VcpuPin,
  type VcpuPlacement,
} from '../contracts/libvirt-machine-tuning';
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
  type FoundMachine,
} from '../inventory/read-calls';
import { uuidBytes } from '../inventory/uuid';
import {
  cpumapLength,
  decodeCpumap,
  encodeCpumap,
  splitCpumaps,
} from './cpumap';
import {
  MAX_IOTHREAD_ID,
  MAX_VCPUS,
  checkBandwidthChange,
  checkBlockIoTuneChange,
  checkCpuSet,
  checkMemoryLimits,
  checkNumaChange,
  checkScope,
  checkSchedulerParameters,
  checkWhole,
  lifecycleCodes,
  scopeFlags,
  scopeIncludesLive,
} from './tuning-input';
import {
  blockIoTuneOf,
  blockIoTuneParams,
  interfaceBandwidthOf,
  interfaceBandwidthParams,
  memoryLimitParams,
  memoryLimitsOf,
  numaParams,
  numaTuningOf,
  schedulerParametersOf,
  schedulerParams,
} from './typed-params';
import { readTuningXml, type TuningXmlFacts } from './tuning-xml';

const logger = new Logger('LibvirtMachineTuning');

/** A full read makes a few dozen calls; on a remote host they add up. */
const READ_DEADLINE_MS = 20_000;

/** `REMOTE_CPUMAPS_MAX`: the most bytes of CPU bitmaps one reply may carry. */
const CPUMAPS_MAX_BYTES = 8_388_608;

/** `REMOTE_NODE_MAX_CELLS`: the most NUMA cells one reply may carry. */
const MAX_CELLS = 1024;

/** The huge page sizes worth reporting, in KiB: 2 MiB and 1 GiB. */
const HUGE_PAGE_SIZES_KIB = [2048, 1_048_576] as const;

/** `virDomainSetMemoryStatsPeriod` takes a signed 32-bit period. */
const MAX_STATS_PERIOD = 2_147_483_647;

/** Errors that mean the host cannot report a section, not that the read failed. */
const unavailableCodes: ReadonlySet<number> = new Set([
  ErrorNumber.ERR_NO_SUPPORT,
  ErrorNumber.ERR_OPERATION_UNSUPPORTED,
  ErrorNumber.ERR_ARGUMENT_UNSUPPORTED,
  ErrorNumber.ERR_CONFIG_UNSUPPORTED,
  ErrorNumber.ERR_OPERATION_INVALID,
  ErrorNumber.ERR_INVALID_ARG,
]);

const isRefused = hasCode(unavailableCodes);

/** Runs a section's read; null when the host cannot answer it. Other failures fail the read. */
const optional = optionalRead(
  (error) => error instanceof UnknownProcedureError || isRefused(error),
);

/**
 * Runs one device's read; null on any libvirt refusal, because a device that
 * has no medium or no shaping support should not hide the others. A machine
 * that vanished still fails the read.
 */
const perDevice = optionalRead(
  (error) =>
    error instanceof LibvirtError && error.code !== ErrorNumber.ERR_NO_DOMAIN,
);

/** Host facts that are nice to have: any libvirt refusal leaves them out. */
const bestEffort = optionalRead((error) => error instanceof LibvirtError);

const parsed = xmlReader(logger, "A machine's XML could not be read.");

const LIVE = DomainModificationImpact.LIVE;
const CONFIG = DomainModificationImpact.CONFIG;

/** What a write runs with, after the scope was checked against the machine's state. */
interface WriteContext {
  client: LibvirtClient;
  dom: NonnullDomain;
  /** The scope's `virDomainModificationImpact` flags. */
  flags: number;
  scope: TuningScope;
  options: { signal: AbortSignal };
}

const vcpuStates: Readonly<Record<number, VcpuPlacement['state']>> = {
  [VcpuState.OFFLINE]: 'offline',
  [VcpuState.RUNNING]: 'running',
  [VcpuState.BLOCKED]: 'blocked',
};

/** The two-phase convention of typed-parameter reads: ask for the count, then for that many. */
const readParams = async (
  read: (nparams: number) => Promise<{ params: TypedParam[]; nparams: number }>,
): Promise<TypedParam[]> => {
  const { nparams } = await read(0);
  if (nparams <= 0) return [];
  return (await read(nparams)).params;
};

/**
 * `LibvirtMachineTuningPort` on the host registry's call pool. A read is one
 * pooled read call with a longer deadline that asks libvirt for each section
 * on both sides (live and stored), in three round trips: the machine, its XML
 * and the host; then every section and the size of each parameter list; then
 * the lists and the CPU pins, whose size only those answers give. A write is
 * one lifecycle call that looks the machine up, checks the scope against its
 * state and the input against the host, then makes one libvirt call. XML is
 * read without `SECURE`.
 */
@Injectable()
export class LibvirtMachineTuningService implements LibvirtMachineTuningPort {
  constructor(private readonly registry: LibvirtHostRegistry) {}

  readTuning(ref: MachineRef, signal?: AbortSignal): Promise<MachineTuning> {
    return this.registry.call(
      ref.hostId,
      {
        procedure: 'domainGetVcpuPinInfo',
        kind: 'read',
        signal,
        deadlineMs: READ_DEADLINE_MS,
      },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const uuid = uuidBytes(ref.uuid);
        const xmlOf = (flags: number) =>
          speculative(
            client.domainGetXmlDesc(
              { dom: domainHandle(uuid), flags },
              options,
            ),
          );
        const liveXml = xmlOf(0);
        const configXml = xmlOf(DomainXMLFlags.INACTIVE);
        const [target, host] = await together([
          findMachine(client, uuid, callSignal),
          this.hostFacts(client, callSignal),
        ]);
        const { dom } = target;
        const factsOf = async (read: ReturnType<typeof xmlOf>) => {
          const { xml } = await read;
          return parsed(() => readTuningXml(xml));
        };
        const xml: TuningPair<TuningXmlFacts> = {
          live: target.running ? await factsOf(liveXml) : null,
          config: target.persistent ? await factsOf(configXml) : null,
        };
        const maplen = cpumapLength(host.cpuCount);
        const slow = slowCalls();
        const vcpuCounts = this.pair(target, async (flags) => {
          const [current, maximum] = await together([
            client.domainGetVcpusFlags({ dom, flags }, options),
            client.domainGetVcpusFlags(
              { dom, flags: flags | DomainVcpuFlags.MAXIMUM },
              options,
            ),
          ]);
          return { current: current.num, maximum: maximum.num };
        });
        const pinsOf = async (
          side: VcpuCounts | null,
          flags: number,
        ): Promise<VcpuPin[] | null> => {
          if (!side) return null;
          const ncpumaps = Math.min(
            side.maximum,
            MAX_VCPUS,
            Math.floor(CPUMAPS_MAX_BYTES / maplen),
          );
          if (ncpumaps <= 0) return [];
          const read = await optional(() =>
            client.domainGetVcpuPinInfo(
              { dom, ncpumaps, maplen, flags },
              options,
            ),
          );
          if (!read) return null;
          return splitCpumaps(read.cpumaps, maplen, read.num).map(
            (map, vcpu) => ({ vcpu, cpus: decodeCpumap(map, host.cpuCount) }),
          );
        };
        const [
          vcpus,
          [liveVcpuPins, configVcpuPins, vcpuPlacement],
          emulatorPin,
          iothreads,
          scheduler,
          memoryLimits,
          numa,
          interfaces,
          disks,
        ] = await together([
          vcpuCounts,
          vcpuCounts.then((counts) =>
            together([
              pinsOf(counts.live, LIVE),
              pinsOf(counts.config, CONFIG),
              this.placement(client, target, counts.live, callSignal),
            ]),
          ),
          this.pair(target, async (flags) => {
            const read = await client.domainGetEmulatorPinInfo(
              { dom, maplen, flags },
              options,
            );
            return read.ret === 0
              ? []
              : decodeCpumap(read.cpumaps.subarray(0, maplen), host.cpuCount);
          }),
          this.pair(target, async (flags): Promise<IothreadPin[]> => {
            const { info } = await slow(() =>
              client.domainGetIothreadInfo({ dom, flags }, options),
            );
            return info
              .map(({ iothreadId, cpumap }) => ({
                id: iothreadId,
                cpus: decodeCpumap(cpumap, host.cpuCount),
              }))
              .sort((a, b) => a.id - b.id);
          }),
          this.scheduler(client, target, callSignal),
          this.pair(target, async (flags) =>
            memoryLimitsOf(
              await readParams((nparams) =>
                client.domainGetMemoryParameters(
                  { dom, nparams, flags },
                  options,
                ),
              ),
            ),
          ),
          this.pair(target, async (flags) =>
            numaTuningOf(
              await readParams((nparams) =>
                client.domainGetNumaParameters(
                  { dom, nparams, flags },
                  options,
                ),
              ),
            ),
          ),
          this.interfaces(client, dom, xml, callSignal),
          this.disks(client, dom, xml, slow, callSignal),
        ]);
        return {
          running: target.running,
          persistent: target.persistent,
          host,
          vcpus,
          vcpuPins: { live: liveVcpuPins, config: configVcpuPins },
          vcpuPlacement,
          emulatorPin,
          iothreads,
          scheduler,
          memoryLimits,
          balloon: {
            live: xml.live?.balloon ?? null,
            config: xml.config?.balloon ?? null,
          },
          memoryStatsPeriod: {
            live: xml.live?.memoryStatsPeriod ?? null,
            config: xml.config?.memoryStatsPeriod ?? null,
          },
          numa,
          interfaces,
          disks,
          lifecycle: {
            live: xml.live?.lifecycle ?? null,
            config: xml.config?.lifecycle ?? null,
          },
        };
      },
    );
  }

  async setVcpus(
    ref: MachineRef,
    count: number,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    const nvcpus = checkWhole(count, 'count', 1, MAX_VCPUS);
    return this.change(
      ref,
      'domainSetVcpusFlags',
      scope,
      signal,
      ({ client, dom, flags, options }) =>
        client.domainSetVcpusFlags({ dom, nvcpus, flags }, options),
    );
  }

  async pinVcpu(
    ref: MachineRef,
    vcpu: number,
    cpus: readonly number[],
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    const vcpuNumber = checkWhole(vcpu, 'vcpu', 0, MAX_VCPUS - 1);
    return this.change(
      ref,
      'domainPinVcpuFlags',
      scope,
      signal,
      async (context) => {
        const cpumap = await this.cpumap(context, cpus);
        await context.client.domainPinVcpuFlags(
          { dom: context.dom, vcpu: vcpuNumber, cpumap, flags: context.flags },
          context.options,
        );
      },
    );
  }

  async pinEmulator(
    ref: MachineRef,
    cpus: readonly number[],
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.change(
      ref,
      'domainPinEmulator',
      scope,
      signal,
      async (context) => {
        const cpumap = await this.cpumap(context, cpus);
        await context.client.domainPinEmulator(
          { dom: context.dom, cpumap, flags: context.flags },
          context.options,
        );
      },
    );
  }

  async pinIothread(
    ref: MachineRef,
    id: number,
    cpus: readonly number[],
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    const iothreadsId = checkWhole(id, 'id', 1, MAX_IOTHREAD_ID);
    return this.change(
      ref,
      'domainPinIothread',
      scope,
      signal,
      async (context) => {
        const cpumap = await this.cpumap(context, cpus);
        await context.client.domainPinIothread(
          { dom: context.dom, iothreadsId, cpumap, flags: context.flags },
          context.options,
        );
      },
    );
  }

  async addIothread(
    ref: MachineRef,
    id: number,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    const iothreadId = checkWhole(id, 'id', 1, MAX_IOTHREAD_ID);
    return this.change(
      ref,
      'domainAddIothread',
      scope,
      signal,
      ({ client, dom, flags, options }) =>
        client.domainAddIothread({ dom, iothreadId, flags }, options),
    );
  }

  async removeIothread(
    ref: MachineRef,
    id: number,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    const iothreadId = checkWhole(id, 'id', 1, MAX_IOTHREAD_ID);
    return this.change(
      ref,
      'domainDelIothread',
      scope,
      signal,
      ({ client, dom, flags, options }) =>
        client.domainDelIothread({ dom, iothreadId, flags }, options),
    );
  }

  async setMemory(
    ref: MachineRef,
    kib: number,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    const memory = BigInt(checkWhole(kib, 'kib', 1));
    return this.change(
      ref,
      'domainSetMemoryFlags',
      scope,
      signal,
      ({ client, dom, flags, options }) =>
        client.domainSetMemoryFlags({ dom, memory, flags }, options),
    );
  }

  async setMemoryStatsPeriod(
    ref: MachineRef,
    seconds: number,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    const period = checkWhole(seconds, 'seconds', 0, MAX_STATS_PERIOD);
    return this.change(
      ref,
      'domainSetMemoryStatsPeriod',
      scope,
      signal,
      ({ client, dom, flags, options }) =>
        client.domainSetMemoryStatsPeriod({ dom, period, flags }, options),
    );
  }

  async setSchedulerParameters(
    ref: MachineRef,
    parameters: SchedulerParameters,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    const params = schedulerParams(checkSchedulerParameters(parameters));
    return this.change(
      ref,
      'domainSetSchedulerParametersFlags',
      scope,
      signal,
      ({ client, dom, flags, options }) =>
        client.domainSetSchedulerParametersFlags(
          { dom, params, flags },
          options,
        ),
    );
  }

  async setMemoryLimits(
    ref: MachineRef,
    limits: MemoryLimits,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    const params = memoryLimitParams(checkMemoryLimits(limits));
    return this.change(
      ref,
      'domainSetMemoryParameters',
      scope,
      signal,
      ({ client, dom, flags, options }) =>
        client.domainSetMemoryParameters({ dom, params, flags }, options),
    );
  }

  async setNumaTuning(
    ref: MachineRef,
    change: NumaTuningChange,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    // The shape is checked before connecting; the nodes against the host below.
    checkNumaChange(change, Number.MAX_SAFE_INTEGER);
    return this.change(
      ref,
      'domainSetNumaParameters',
      scope,
      signal,
      async ({ client, dom, flags, options }) => {
        const nodeCount =
          change.nodeset === undefined
            ? 1
            : await this.numaNodeCount(client, options.signal);
        const params = numaParams(checkNumaChange(change, nodeCount));
        await client.domainSetNumaParameters({ dom, params, flags }, options);
      },
    );
  }

  async setInterfaceBandwidth(
    ref: MachineRef,
    device: string,
    change: InterfaceBandwidthChange,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    const params = interfaceBandwidthParams(checkBandwidthChange(change));
    return this.change(
      ref,
      'domainSetInterfaceParameters',
      scope,
      signal,
      async (context) => {
        const name = await this.device(context, 'interface', device);
        await context.client.domainSetInterfaceParameters(
          { dom: context.dom, device: name, params, flags: context.flags },
          context.options,
        );
      },
    );
  }

  async setBlockIoTune(
    ref: MachineRef,
    disk: string,
    change: BlockIoTuneChange,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    const params = blockIoTuneParams(checkBlockIoTuneChange(change));
    return this.change(
      ref,
      'domainSetBlockIoTune',
      scope,
      signal,
      async (context) => {
        const name = await this.device(context, 'disk', disk);
        await context.client.domainSetBlockIoTune(
          { dom: context.dom, disk: name, params, flags: context.flags },
          context.options,
        );
      },
    );
  }

  async setLifecycleAction(
    ref: MachineRef,
    event: LifecycleEvent,
    action: LifecycleAction,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void> {
    const codes = lifecycleCodes(event, action);
    return this.change(
      ref,
      'domainSetLifecycleAction',
      scope,
      signal,
      ({ client, dom, flags, options }) =>
        client.domainSetLifecycleAction(
          { dom, type: codes.type, action: codes.action, flags },
          options,
        ),
    );
  }

  /**
   * Runs one write: looks the machine up, refuses a scope its state cannot
   * take, then applies the change. An input error found against the host is
   * carried out of the call so the registry does not map it to `Failed`.
   */
  private async change(
    ref: MachineRef,
    procedure: string,
    scope: TuningScope,
    signal: AbortSignal | undefined,
    apply: (context: WriteContext) => Promise<unknown>,
  ): Promise<void> {
    const checkedScope = checkScope(scope);
    const refused = await this.registry.call(
      ref.hostId,
      { procedure, kind: 'lifecycle', signal },
      async (client, callSignal): Promise<MachineTuningInputError | null> => {
        const target = await findMachine(
          client,
          uuidBytes(ref.uuid),
          callSignal,
        );
        if (scopeIncludesLive(checkedScope) && !target.running)
          throw new LibvirtAdapterError('InvalidState');
        if (checkedScope !== 'live' && !target.persistent)
          throw new LibvirtAdapterError('InvalidState');
        try {
          await apply({
            client,
            dom: target.dom,
            flags: scopeFlags(checkedScope),
            scope: checkedScope,
            options: { signal: callSignal },
          });
          return null;
        } catch (error) {
          if (error instanceof MachineTuningInputError) return error;
          throw error;
        }
      },
    );
    if (refused) throw refused;
  }

  /** The bitmap for `cpus`, checked against the host's CPU count. */
  private async cpumap(
    { client, options }: WriteContext,
    cpus: readonly number[],
  ): Promise<Uint8Array> {
    const { ret: cpuCount } = await client.nodeGetCpuMap(
      { needMap: 0, needOnline: 0, flags: 0 },
      options,
    );
    return encodeCpumap(checkCpuSet(cpus, cpuCount, 'cpus'), cpuCount);
  }

  /**
   * The device name libvirt takes for an interface (its MAC or target) or a
   * disk (its target), checked against each side the scope changes.
   */
  private async device(
    { client, dom, scope, options }: WriteContext,
    kind: 'interface' | 'disk',
    name: string,
  ): Promise<string> {
    const wanted = name.trim();
    const flagsList: number[] = [];
    if (scopeIncludesLive(scope)) flagsList.push(0);
    if (scope !== 'live') flagsList.push(DomainXMLFlags.INACTIVE);
    for (const flags of flagsList) {
      const { xml } = await client.domainGetXmlDesc({ dom, flags }, options);
      const facts = parsed(() => readTuningXml(xml));
      const found =
        kind === 'interface'
          ? facts.interfaces.some(
              (iface) =>
                iface.mac === wanted.toLowerCase() || iface.target === wanted,
            )
          : facts.disks.some((disk) => disk.target === wanted);
      if (!found) {
        throw new MachineTuningInputError(
          'unknown_device',
          kind === 'interface' ? 'device' : 'disk',
          `The machine has no ${kind} ${kind === 'interface' ? 'with this MAC address or target' : 'with this target'}.`,
        );
      }
    }
    return kind === 'interface' && wanted.includes(':')
      ? wanted.toLowerCase()
      : wanted;
  }

  private async numaNodeCount(
    client: LibvirtClient,
    signal: AbortSignal,
  ): Promise<number> {
    const read = await bestEffort(() =>
      client.nodeGetCellsFreeMemory(
        { startCell: 0, maxcells: MAX_CELLS },
        { signal },
      ),
    );
    return Math.max(1, read?.cells.length ?? 0);
  }

  /** Reads a section live (running machines) and stored (persistent machines). */
  private async pair<T>(
    target: FoundMachine,
    read: (flags: number) => Promise<T>,
  ): Promise<TuningPair<T>> {
    const [live, config] = await together([
      target.running ? optional(() => read(LIVE)) : null,
      target.persistent ? optional(() => read(CONFIG)) : null,
    ]);
    return { live, config };
  }

  private async hostFacts(
    client: LibvirtClient,
    signal: AbortSignal,
  ): Promise<HostTuningFacts> {
    const options = { signal };
    const [map, cells, pages] = await together([
      client.nodeGetCpuMap({ needMap: 1, needOnline: 1, flags: 0 }, options),
      bestEffort(() =>
        client.nodeGetCellsFreeMemory(
          { startCell: 0, maxcells: MAX_CELLS },
          options,
        ),
      ),
      together(
        HUGE_PAGE_SIZES_KIB.map((sizeKib) =>
          // Cell -1 is the whole host; a size the host lacks is refused on its own.
          bestEffort(() =>
            client.nodeGetFreePages(
              { pages: [sizeKib], startCell: -1, cellCount: 1, flags: 0 },
              options,
            ),
          ),
        ),
      ),
    ]);
    const numaCells: HostNumaCell[] = (cells?.cells ?? []).map(
      (free, cell) => ({ cell, freeBytes: Number(free) }),
    );
    const hugePages: HostHugePages[] = HUGE_PAGE_SIZES_KIB.flatMap(
      (sizeKib, index) => {
        const free = pages[index]?.counts[0];
        return free === undefined ? [] : [{ sizeKib, freePages: Number(free) }];
      },
    );
    return {
      cpuCount: map.ret,
      onlineCpus: decodeCpumap(map.cpumap, map.ret),
      numaCells,
      hugePages: hugePages.length > 0 ? hugePages : null,
    };
  }

  private async placement(
    client: LibvirtClient,
    { dom, running }: FoundMachine,
    live: VcpuCounts | null,
    signal: AbortSignal,
  ): Promise<VcpuPlacement[] | null> {
    if (!running || !live) return null;
    const maxinfo = Math.min(live.maximum, MAX_VCPUS);
    if (maxinfo <= 0) return [];
    const read = await optional(() =>
      client.domainGetVcpus({ dom, maxinfo, maplen: 0 }, { signal }),
    );
    if (!read) return null;
    return read.info.map((info) => ({
      vcpu: info.number,
      state: vcpuStates[info.state] ?? 'unknown',
      cpu: info.cpu >= 0 ? info.cpu : null,
      cpuTimeNs: Number(info.cpuTime),
    }));
  }

  private async scheduler(
    client: LibvirtClient,
    target: FoundMachine,
    signal: AbortSignal,
  ): Promise<MachineScheduler | null> {
    const { dom } = target;
    const type = await optional(() =>
      client.domainGetSchedulerType({ dom }, { signal }),
    );
    if (!type) return null;
    const parameters = await this.pair(target, async (flags) => {
      if (type.nparams <= 0) return {};
      const { params } = await client.domainGetSchedulerParametersFlags(
        { dom, nparams: type.nparams, flags },
        { signal },
      );
      return schedulerParametersOf(params);
    });
    return { type: type.type, parameters };
  }

  private async interfaces(
    client: LibvirtClient,
    dom: NonnullDomain,
    xml: TuningPair<TuningXmlFacts>,
    signal: AbortSignal,
  ): Promise<InterfaceTuning[]> {
    const live = new Map(xml.live?.interfaces.map((i) => [i.mac, i]) ?? []);
    const config = new Set(xml.config?.interfaces.map((i) => i.mac) ?? []);
    const macs = [...new Set([...live.keys(), ...config])];
    const read = (device: string, flags: number) =>
      perDevice(async () =>
        interfaceBandwidthOf(
          await readParams((nparams) =>
            client.domainGetInterfaceParameters(
              { dom, device, nparams, flags },
              { signal },
            ),
          ),
        ),
      );
    return mapWithConcurrency(macs, READ_CONCURRENCY, async (mac) => {
      const [liveBandwidth, configBandwidth] = await together([
        live.has(mac) ? read(mac, LIVE) : null,
        config.has(mac) ? read(mac, CONFIG) : null,
      ]);
      return {
        mac,
        target: live.get(mac)?.target ?? null,
        bandwidth: { live: liveBandwidth, config: configBandwidth },
      };
    });
  }

  private async disks(
    client: LibvirtClient,
    dom: NonnullDomain,
    xml: TuningPair<TuningXmlFacts>,
    slow: ReturnType<typeof slowCalls>,
    signal: AbortSignal,
  ): Promise<DiskTuning[]> {
    const live = new Map(xml.live?.disks.map((d) => [d.target, d]) ?? []);
    const config = new Map(xml.config?.disks.map((d) => [d.target, d]) ?? []);
    const targets = [...new Set([...live.keys(), ...config.keys()])];
    const read = (disk: string, flags: number) =>
      perDevice(async () =>
        blockIoTuneOf(
          await readParams((nparams) =>
            slow(() =>
              client.domainGetBlockIoTune(
                { dom, disk, nparams, flags },
                { signal },
              ),
            ),
          ),
        ),
      );
    return mapWithConcurrency(targets, READ_CONCURRENCY, async (target) => {
      const [liveTune, configTune] = await together([
        live.has(target) ? read(target, LIVE) : null,
        config.has(target) ? read(target, CONFIG) : null,
      ]);
      return {
        target,
        device: (live.get(target) ?? config.get(target))?.device ?? 'disk',
        ioTune: { live: liveTune, config: configTune },
      };
    });
  }
}
