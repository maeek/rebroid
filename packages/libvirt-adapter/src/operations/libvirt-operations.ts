import type { Readable } from 'node:stream';
import { listOf } from '@rebroid/agent-protocol';
import type { z } from 'zod';
import type { OpenedVnc } from '../contracts/libvirt-console.port';
import type { LibvirtPorts } from '../libvirt-host';
import * as args from './args';
import * as results from './results';

type Schemas = readonly z.ZodType[];

export interface ValueOperation {
  kind: 'read' | 'change';
  /** One schema per argument before the signal, so its length says where the signal goes. */
  args: Schemas;
  result: z.ZodType;
  /** The result's property that holds the time of the read, by the host's clock. */
  agentTime?: string;
  /** What a remote caller waits at most. The adapter's own deadlines are shorter. */
  deadlineMs: number;
}

/** Answers with a byte stream. */
interface DuplexOperation {
  kind: 'duplex';
  args: Schemas;
  deadlineMs: number;
}

/** Sends a byte stream, which its caller ends. */
interface UploadOperation {
  kind: 'upload';
  args: Schemas;
}

/** How an operation travels to a host agent. */
export type OperationSpec = ValueOperation | DuplexOperation | UploadOperation;

type BeforeSignal<Parameters extends unknown[]> =
  Required<Parameters> extends [...infer Args, Readable, AbortSignal]
    ? Args
    : Required<Parameters> extends [...infer Args, AbortSignal]
      ? Args
      : never;

type ArgSchemas<
  Parameters extends unknown[],
  Args extends unknown[] = BeforeSignal<Parameters>,
> = {
  readonly [Index in keyof Args]: Index extends keyof Parameters
    ? z.ZodType<Parameters[Index]>
    : never;
};

type SpecOf<Method> = Method extends (
  ...parameters: infer Parameters
) => Promise<infer Result>
  ? [Result] extends [OpenedVnc]
    ? DuplexOperation & { args: ArgSchemas<Parameters> }
    : | (ValueOperation & {
          args: ArgSchemas<Parameters>;
          result: z.ZodType<Result>;
          agentTime?: keyof NonNullable<Result>;
        })
      | (Required<Parameters> extends [...unknown[], Readable, AbortSignal]
          ? UploadOperation & { args: ArgSchemas<Parameters> }
          : never)
  : never;

const MINUTE = 60_000;

const operation =
  <Kind extends ValueOperation['kind']>(kind: Kind, deadlineMs: number) =>
  <const Args extends Schemas, Result extends z.ZodType>(
    argSchemas: Args,
    result: Result,
    options: { deadlineMs: number } = { deadlineMs },
  ) => ({ kind, args: argSchemas, result, ...options });

const read = operation('read', 30_000);
const change = operation('change', 90_000);

const { ref, hostId, scope } = args;
const { nothing } = results;

/**
 * Every method of every port. A method missing here, one too many, or one
 * whose schemas are not those of the contract does not compile.
 *
 * Nothing repeats a change on its own. The letter says what a person's repeat
 * after an uncertain result does. S: the same state again. G: it is refused, or
 * reports an error, and does no harm. U: it acts again. Reads have none.
 *
 * `preview`, `apply` and `create` take XML that may hold a password. Neither
 * arguments nor results are ever logged.
 */
export const libvirtOperations = {
  inventory: {
    readHostSnapshot: read([hostId], results.hostSnapshot),
    readHostResources: {
      ...read([hostId], results.hostResources),
      agentTime: 'collectedAtMs',
    },
    getMachine: read([ref], results.machine),
    getMachineXml: read([ref], results.xml),
    getMachineStats: {
      ...read([ref], results.machineStats.nullable()),
      agentTime: 'sampledAtMs',
    },
    listNetworks: read([hostId], listOf(results.network)),
    getNetworkXml: read([ref], results.xml),
    listStoragePools: read([hostId], listOf(results.pool)),
    listVolumes: read([hostId, args.text], listOf(results.volume)),
  },
  console: {
    getConsoleInfo: read([ref], results.consoleInfo),
    getRun: read([ref], results.machineRun.nullable()),
    screenshot: read([ref], results.machineScreenshot),
    setUpConsole: change([ref], results.consoleSetup), // S
    openVnc: { kind: 'duplex', args: [ref, args.number], deadlineMs: 15_000 },
  },
  machineLifecycle: {
    start: change([ref], nothing), // G
    shutdown: change([ref], nothing), // U
    forceOff: change([ref], nothing), // U
    reboot: change([ref], nothing), // U
    reset: change([ref], nothing), // U
    pause: change([ref], nothing), // G
    resume: change([ref], nothing), // G
    setAutostart: change([ref, args.flag], nothing), // S
  },
  machineDefinition: {
    hostDevices: read([ref], listOf(results.hostDevice)),
    read: read([ref], results.machineDefinition),
    preview: read([ref, args.definitionChange], results.definitionPreview),
    apply: change([ref, args.definitionChange], results.definitionOutcome), // G: the revision
    discardDifferences: read([ref], results.discardDifferences),
    discardPending: change([ref, args.text], results.definitionOutcome), // G: the revision
  },
  machineInsights: {
    pendingChanges: read([ref], results.pendingChanges),
    compatibility: read([ref], results.compatibility),
    health: read([ref], results.machineHealth),
    guest: { ...read([ref], results.guestInfo), agentTime: 'readAtMs' },
  },
  machineProvisioning: {
    capabilities: read([hostId], results.provisioningCapabilities),
    domainXml: read([hostId, args.blueprint], results.xml),
    // G: the uuid. Longer than `createDeadlineMs`, which allows 2 h for a copy.
    create: change(
      [hostId, args.blueprint, args.xml.nullable()],
      results.createdObject,
      { deadlineMs: 125 * MINUTE },
    ),
    removalDisks: read([ref], listOf(results.removalDisk)),
    // G. Three calls, then 10 min for the volumes.
    remove: change([ref, args.removal], results.removalReport, {
      deadlineMs: 12 * MINUTE,
    }),
  },
  machineSnapshots: {
    list: read([ref], listOf(results.machineSnapshot)),
    // G
    create: change([ref, args.snapshotRequest], results.machineSnapshot, {
      deadlineMs: 11 * MINUTE,
    }),
    definitionChanges: read(
      [ref, args.text],
      listOf(results.definitionDifference),
    ),
    // U
    revert: change([ref, args.text], nothing, { deadlineMs: 11 * MINUTE }),
    // G
    delete: change([ref, args.text], nothing, { deadlineMs: 11 * MINUTE }),
  },
  machineStorage: {
    listDisks: read([ref], listOf(results.storageDisk)),
    resizeDisk: change([ref, args.text, args.number], nothing), // S
    // U
    startBlockJob: change(
      [ref, args.text, args.blockJobRequest],
      results.blockJob.nullable(),
    ),
    // G
    abortBlockJob: change([ref, args.text, args.flag], nothing, {
      deadlineMs: 150_000,
    }),
    setBlockJobSpeed: change([ref, args.text, args.number], nothing), // S
    jobStats: read([ref, args.jobStatsOptions], results.jobStats),
    abortJob: change([ref], nothing), // G
    listCheckpoints: read([ref], listOf(results.checkpoint)),
    createCheckpoint: change([ref, args.checkpointRequest], results.checkpoint), // G
    // G
    deleteCheckpoint: change(
      [ref, args.text, args.checkpointDeleteOptions],
      nothing,
    ),
    beginBackup: change([ref, args.backupRequest], nothing), // U
    backup: read([ref], results.machineBackup.nullable()),
    freezeFilesystems: change([ref, args.mountpoints], results.count), // U
    thawFilesystems: change([ref, args.mountpoints], results.count), // S
  },
  machineTuning: {
    readTuning: read([ref], results.machineTuning),
    setVcpus: change([ref, args.number, scope], nothing), // S
    pinVcpu: change([ref, args.number, args.cpus, scope], nothing), // S
    pinEmulator: change([ref, args.cpus, scope], nothing), // S
    pinIothread: change([ref, args.number, args.cpus, scope], nothing), // S
    addIothread: change([ref, args.number, scope], nothing), // G
    removeIothread: change([ref, args.number, scope], nothing), // G
    setMemory: change([ref, args.number, scope], nothing), // S
    setMemoryStatsPeriod: change([ref, args.number, scope], nothing), // S
    // S
    setSchedulerParameters: change(
      [ref, args.schedulerParameters, scope],
      nothing,
    ),
    setMemoryLimits: change([ref, args.memoryLimits, scope], nothing), // S
    setNumaTuning: change([ref, args.numaTuningChange, scope], nothing), // S
    // S
    setInterfaceBandwidth: change(
      [ref, args.text, args.interfaceBandwidthChange, scope],
      nothing,
    ),
    // S
    setBlockIoTune: change(
      [ref, args.text, args.blockIoTuneChange, scope],
      nothing,
    ),
    // S
    setLifecycleAction: change(
      [ref, args.lifecycleEvent, args.lifecycleAction, scope],
      nothing,
    ),
  },
  networkConfig: {
    read: read([ref], results.networkDocuments),
    define: change([ref, args.xml], nothing), // S
    applyLive: change([ref, args.liveUpdates], nothing), // U
    dhcpLeases: read([ref], listOf(results.dhcpLease)),
  },
  networkLifecycle: {
    start: change([ref], nothing), // G
    stop: change([ref], nothing), // G
    setAutostart: change([ref, args.flag], nothing), // S
    define: change([hostId, args.networkDefinition], results.text), // G: the name
    remove: change([ref], nothing), // G
  },
  storagePools: {
    create: change([hostId, args.poolSpec], results.createdObject), // G: the name
    activate: change([ref], nothing), // G
    deactivate: change([ref], nothing), // G
    setAutostart: change([ref, args.flag], nothing), // S
    remove: change([ref], nothing), // G
    deleteVolume: change([args.volumeRef], nothing), // G
    // G: the name
    createVolume: change([ref, args.volumeSpec], nothing, {
      deadlineMs: 11 * MINUTE,
    }),
    uploadVolume: { kind: 'upload', args: [ref, args.volumeSpec] }, // G: the name
  },
} as const satisfies {
  [Port in keyof LibvirtPorts]: {
    [Method in keyof LibvirtPorts[Port]]: SpecOf<LibvirtPorts[Port][Method]>;
  };
};
