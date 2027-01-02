import {
  type DuplexOperation,
  listOf,
  type ValueOperation,
} from '@rebroid/agent-protocol';
import type { z } from 'zod';
import type {
  EnginePorts,
  OpenedContainerLogs,
} from '../contracts/engine-ports';
import * as args from './args';
import * as results from './results';

type BeforeSignal<Parameters extends unknown[]> =
  Required<Parameters> extends [...infer Args, AbortSignal] ? Args : never;

type ArgSchemas<
  Parameters extends unknown[],
  Args extends unknown[] = BeforeSignal<Parameters>,
> = {
  readonly [Index in keyof Args]: z.ZodType<Args[Index]>;
};

type SpecOf<Method> = Method extends (
  ...parameters: infer Parameters
) => Promise<infer Result>
  ? [Result] extends [OpenedContainerLogs]
    ? DuplexOperation & { args: ArgSchemas<Parameters> }
    : ValueOperation & {
        args: ArgSchemas<Parameters>;
        result: z.ZodType<Result>;
      }
  : never;

const operation =
  <Kind extends ValueOperation['kind']>(kind: Kind, deadlineMs: number) =>
  <const Args extends ValueOperation['args'], Result extends z.ZodType>(
    argSchemas: Args,
    result: Result,
  ) => ({ kind, args: argSchemas, result, deadlineMs });

const read = operation('read', 30_000);
const change = operation('change', 90_000);
/** Two runs of ten minutes, and what it takes to start and remove them. */
const lastingRead = operation('read', 1_500_000);
/** A command and what comes before it. It ends when nobody waits for it, and changes nothing that a list shows. */
const command = operation('read', args.maxCommandMs + 60_000);
/** As long as an engine may take for the work that it does in one go. */
const lastingChange = operation('change', 600_000);

const { ref, imageRef, hostId } = args;
const { nothing } = results;

/**
 * Every method of every port. A method missing here, one too many, or one
 * whose schemas are not those of the contract does not compile.
 *
 * Neither arguments nor results are ever logged: what the engine says about a
 * container holds its environment, and that its secrets.
 */
export const engineOperations = {
  containers: {
    list: read([hostId], listOf(results.container)),
    inspect: read([ref], results.containerDetails),
    summary: read([ref], results.containerSummary),
    changeTarget: read([ref], results.changeTarget),
    stats: read([ref], results.containerStats),
    usage: read([hostId], listOf(results.runningContainerUsage)),
    processes: read([ref], results.containerProcesses),
    openLogs: {
      kind: 'duplex',
      args: [ref, args.logRequest],
      deadlineMs: 30_000,
    },
    openShell: {
      kind: 'duplex',
      args: [ref, args.shellRequest],
      deadlineMs: 15_000,
    },
    // No change that a list shows.
    resizeShell: read([ref, args.shellId, args.shellSize], nothing),
    closeShell: read([ref, args.shellId], results.closedShell),
    runCommand: command([ref, args.commandRequest], results.commandOutput),
    start: change([ref], nothing),
    stop: change([ref], nothing),
    restart: change([ref], nothing),
    kill: change([ref], nothing),
    pause: change([ref], nothing),
    unpause: change([ref], nothing),
    rename: change([ref, args.containerName], nothing),
    remove: change([ref, args.removal], nothing),
    startUpdate: change([ref], results.startedUpdate),
    updateProgress: read([ref], results.containerUpdate),
    settings: read([ref], results.containerSettings),
    startEdit: change([ref, args.containerEdit], results.startedUpdate),
    copy: change([ref, args.containerCopy], results.containerCopied),
  },
  images: {
    list: read([hostId], listOf(results.image)),
    inspect: read([imageRef], results.imageDetails),
    registryDigest: read([hostId, args.imageReference], results.digest),
    remove: change([imageRef, args.removal], nothing),
    startPull: change([hostId, args.imageReference], results.startedPull),
    pullProgress: read([ref], results.imagePull),
  },
  networks: {
    list: read([hostId], listOf(results.network)),
    inspect: read([ref], results.networkDetails),
    remove: change([ref], nothing),
    detach: change([ref, args.id], results.networkMembership),
    connect: change(
      [ref, args.id, args.networkConnection],
      results.networkMembership,
    ),
  },
  volumes: {
    list: read([hostId], listOf(results.volume)),
    inspect: read([ref], results.volumeDetails),
    remove: change([ref], nothing),
    measureSizes: lastingRead(
      [hostId, args.measuredVolumes],
      listOf(results.volumeSize),
    ),
  },
  system: {
    info: read([hostId], results.engineInfo),
    security: read([hostId], results.engineSecurity),
    unusedBuildCache: read([hostId, args.buildCacheAge], results.buildCache),
    pruneBuildCache: lastingChange(
      [hostId, args.buildCacheAge],
      results.prunedBuildCache,
    ),
  },
} as const satisfies {
  [Port in keyof EnginePorts]: {
    [Method in keyof EnginePorts[Port]]: SpecOf<EnginePorts[Port][Method]>;
  };
};
