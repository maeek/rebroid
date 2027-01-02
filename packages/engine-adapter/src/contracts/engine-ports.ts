import type {
  ContainerCopy,
  ContainerSettings,
  CopyContainer,
  StartContainerEdit,
} from '@rebroid/core/contracts/docker';
import type { Duplex } from 'node:stream';
import type {
  ContainerProcesses,
  ContainerResourceUsage,
  RunningContainerUsage,
  InventoryVolume,
  PlatformContainer,
  PlatformImage,
  PlatformNetwork,
} from './platform';

/** The host Rebroid itself runs on. */
export const LOCAL_ENGINE_HOST = 'local';

/** A container, image, network, volume or image pull of one host. */
export interface EngineRef {
  hostId: string;
  id: string;
}

/** What the engine itself answers about a resource. */
export type EngineInspect = Record<string, unknown>;

export interface EngineInfo {
  name: string;
  serverVersion: string | null;
  operatingSystem: string | null;
  architecture: string | null;
  kernelVersion: string | null;
  cpus: number | null;
  memoryBytes: number | null;
  /** The folder of the host where the engine keeps everything. An older agent does not send it. */
  dataRoot?: string | null;
  /** An older agent does not send it. */
  storageDriver?: string | null;
  /** How the engine is set up and what it holds. An older agent does not send it. */
  details?: EngineDetails;
}

/** Nothing here names an address with a password in it. */
export interface EngineDetails {
  containers: {
    total: number | null;
    running: number | null;
    paused: number | null;
    stopped: number | null;
  };
  images: number | null;
  loggingDriver: string | null;
  cgroupDriver: string | null;
  cgroupVersion: string | null;
  defaultRuntime: string | null;
  runtimes: string[];
  /** Whether containers keep running while the engine restarts. */
  liveRestore: boolean | null;
  /** Such as `seccomp`, `apparmor` and `rootless`. */
  securityOptions: string[];
  registryMirrors: string[];
  /** The registries that the engine talks to without checking who they are. */
  insecureRegistries: string[];
  /** Whether the engine reaches registries through a proxy. */
  usesProxy: boolean;
  /** What the engine itself warns about. */
  warnings: string[];
}

/** What the process beside the engine reads from its own kernel. Null is what could not be read. */
export interface HostKernel {
  release: string;
  /** `kernel.unprivileged_bpf_disabled`. */
  unprivilegedBpfDisabled: number | null;
  /** Whether the kernel runs in a virtual machine. */
  hypervisor: boolean | null;
}

/** What the security audit reads of a host. */
export interface EngineSecurity {
  /** As the engine sends them, such as `name=seccomp,profile=builtin`. */
  securityOptions: string[];
  cgroupVersion: string | null;
  kernelVersion: string | null;
  /** The kernel beside the engine. It is the engine's own only when its release is `kernelVersion`. */
  kernel: HostKernel;
}

/** Volumes that one measurement takes at most. */
export const maxMeasuredVolumes = 8;

export interface VolumeSizeResult {
  name: string;
  outcome:
    | { status: 'measured'; bytes: number }
    | { status: 'failed'; reason: string }
    /** The volume no longer exists. */
    | { status: 'missing' };
}

/** Takes only what no build used for so many days, or everything for 0. */
export interface BuildCacheAge {
  days: number;
}

export interface ContainerChangeTarget {
  /** The full id, whatever the container was asked for by. */
  id: string;
  /** The kind of machine it belongs to, from its labels, with that machine's id. */
  kind: string | null;
  applicationId: string | null;
  /** Why the container must not be started, stopped or removed. */
  refusal: string | null;
}

export interface ContainerLogRequest {
  /** How many of the newest lines, 1 to 10,000. */
  tail: number;
  /** Leaves out what is older, by the host's clock. */
  sinceSeconds: number | null;
}

/**
 * A log with timestamps, as Docker sends it: in frames, or as plain text for a
 * container with a terminal. It ends after the newest line.
 */
export interface OpenedContainerLogs {
  stream: Duplex;
  transport: 'local' | 'agent';
}

export interface ShellSize {
  cols: number;
  rows: number;
}

export interface ShellRequest {
  /** Whoever opens the shell names it, with a UUID. */
  shellId: string;
  /** Of the run that was looked at. A container that started again since has no shell. */
  startedAt: string;
  /** Null for the user that the container runs as. */
  user: string | null;
}

/** The message of the refusal when the container has no such user. */
export const unknownShellUser = 'That user does not exist in this container.';

export interface CommandRequest {
  /** The program and its arguments, passed on as they are. No shell is added. */
  command: string[];
  /** Null for the user that the container runs as. */
  user: string | null;
  /** Null for the folder of the container. */
  workingDirectory: string | null;
  /** How long somebody waits. The command itself may go on. */
  timeoutMs: number;
}

export interface ContainerCommandOutput {
  exitCode: number;
  /** The newest part of what the command printed. Empty when it is not text. */
  stdout: string;
  stderr: string;
  outputTruncated: boolean;
  outputIsText: boolean;
}

/** The message of the refusal when a command could reach the host from the container. */
export const commandReachesHost =
  'Commands cannot run in this container because it has access to the host or to the data of its agent.';

/** A container that was attached to a network, or detached from it. */
export interface NetworkMembership {
  /** The full ids. */
  networkId: string;
  containerId: string;
}

/** What a container wants on a network that it joins. */
export interface NetworkConnection {
  /** Null lets the engine choose. */
  ipv4Address: string | null;
  ipv6Address: string | null;
  /** Other names under which containers on this network find it. */
  aliases: string[];
}

export const imagePullPhases = [
  'queued',
  'contacting-registry',
  'transferring-layers',
  'pulled',
  'failed',
] as const;

export interface EngineImagePull {
  id: string;
  image: string;
  phase: (typeof imagePullPhases)[number];
  /** Why it failed. */
  message: string | null;
}

export const containerUpdatePhases = [
  'queued',
  'pulling',
  'replacing',
  /** The new container runs and is watched for a while. */
  'checking',
  'updated',
  /** The registry had nothing newer, so nothing was changed. */
  'unchanged',
  /** The new container did not work, and the old one is back. */
  'restored',
  'failed',
] as const;

export interface EngineContainerUpdate {
  id: string;
  /** The container that is updated, then the one that took its place. */
  containerId: string;
  name: string;
  image: string;
  phase: (typeof containerUpdatePhases)[number];
  /** Why it was restored or failed, or what is left to do after it. */
  message: string | null;
}

/** What an edit changes. Neither it nor a copy may be logged: they hold secrets. */
export type ContainerEdit = Omit<StartContainerEdit, 'containerId'>;

/**
 * Administration of the engines of several hosts. Every method takes its host
 * first, itself or in a reference, and fails with an `EngineError`. A change
 * finds the resource first and refuses it before anything is sent. Joining
 * related rows, such as the image of a container, is the caller's work.
 */
export interface EnginePorts {
  containers: {
    list(hostId: string, signal?: AbortSignal): Promise<PlatformContainer[]>;
    inspect(
      ref: EngineRef,
      signal?: AbortSignal,
    ): Promise<{ container: PlatformContainer; inspect: EngineInspect }>;
    summary(
      ref: EngineRef,
      signal?: AbortSignal,
    ): Promise<{ container: PlatformContainer; startedAt: string | null }>;
    /** Reads which container a change would change. */
    changeTarget(
      ref: EngineRef,
      signal?: AbortSignal,
    ): Promise<ContainerChangeTarget>;
    stats(
      ref: EngineRef,
      signal?: AbortSignal,
    ): Promise<ContainerResourceUsage>;
    /** Measures every running container. One that ends meanwhile is left out. */
    usage(
      hostId: string,
      signal?: AbortSignal,
    ): Promise<RunningContainerUsage[]>;
    processes(
      ref: EngineRef,
      signal?: AbortSignal,
    ): Promise<ContainerProcesses>;
    /** The signal also ends the stream. */
    openLogs(
      ref: EngineRef,
      request: ContainerLogRequest,
      signal?: AbortSignal,
    ): Promise<OpenedContainerLogs>;
    /**
     * An interactive shell, by the full id of its container. The signal ends
     * the opening, and destroying the stream ends the shell with what it
     * started.
     */
    openShell(
      ref: EngineRef,
      request: ShellRequest,
      signal?: AbortSignal,
    ): Promise<{ stream: Duplex; transport: 'local' | 'agent' }>;
    resizeShell(
      ref: EngineRef,
      shellId: string,
      size: ShellSize,
      signal?: AbortSignal,
    ): Promise<void>;
    /** Ends a shell, if it did not end by itself, and answers once it is gone. */
    closeShell(
      ref: EngineRef,
      shellId: string,
      signal?: AbortSignal,
    ): Promise<{ exitCode: number | null }>;
    /**
     * Runs a command to its end, whatever its exit code. Refused in a container
     * that leads to the host. The signal and the time limit only end the
     * waiting: an engine cannot stop a command that it started.
     */
    runCommand(
      ref: EngineRef,
      request: CommandRequest,
      signal?: AbortSignal,
    ): Promise<ContainerCommandOutput>;
    start(ref: EngineRef, signal?: AbortSignal): Promise<void>;
    /**
     * Gives an ordinary container its own time to stop, up to a minute. One
     * that a Rebroid manages is stopped at once.
     */
    stop(ref: EngineRef, signal?: AbortSignal): Promise<void>;
    /** Stops as `stop` does, then starts. Starts a container that is off. */
    restart(ref: EngineRef, signal?: AbortSignal): Promise<void>;
    /** Ends it at once, without a chance to save anything. */
    kill(ref: EngineRef, signal?: AbortSignal): Promise<void>;
    pause(ref: EngineRef, signal?: AbortSignal): Promise<void>;
    unpause(ref: EngineRef, signal?: AbortSignal): Promise<void>;
    rename(ref: EngineRef, name: string, signal?: AbortSignal): Promise<void>;
    remove(
      ref: EngineRef,
      options: { force: boolean },
      signal?: AbortSignal,
    ): Promise<void>;
    /**
     * Pulls the image of an ordinary container again and puts a container with
     * the same settings in its place. Joins a running update of the same one.
     */
    startUpdate(ref: EngineRef, signal?: AbortSignal): Promise<{ id: string }>;
    /** Of an update or an edit, by the id that its start answered. */
    updateProgress(
      ref: EngineRef,
      signal?: AbortSignal,
    ): Promise<EngineContainerUpdate>;
    /** What an edit or a copy starts from, and why neither is possible. */
    settings(ref: EngineRef, signal?: AbortSignal): Promise<ContainerSettings>;
    /**
     * Puts a container with other settings in the place of this one, or brings
     * it back when the new one does not work. A conflict while an update or
     * another edit of it runs.
     */
    startEdit(
      ref: EngineRef,
      edit: ContainerEdit,
      signal?: AbortSignal,
    ): Promise<{ id: string }>;
    /** Creates a container like this one, and says what it did not take over. */
    copy(
      ref: EngineRef,
      copy: CopyContainer,
      signal?: AbortSignal,
    ): Promise<ContainerCopy>;
  };
  images: {
    list(hostId: string, signal?: AbortSignal): Promise<PlatformImage[]>;
    inspect(
      ref: EngineRef,
      signal?: AbortSignal,
    ): Promise<{ image: PlatformImage; inspect: EngineInspect }>;
    /** The digest a registry has for an image name now. Pulls nothing. */
    registryDigest(
      hostId: string,
      reference: string,
      signal?: AbortSignal,
    ): Promise<string>;
    /** Removes the image itself, with all its names. */
    remove(
      ref: EngineRef,
      options: { force: boolean },
      signal?: AbortSignal,
    ): Promise<void>;
    /** Joins a running pull of the same image. */
    startPull(
      hostId: string,
      reference: string,
      signal?: AbortSignal,
    ): Promise<{ id: string }>;
    pullProgress(
      ref: EngineRef,
      signal?: AbortSignal,
    ): Promise<EngineImagePull>;
  };
  networks: {
    list(hostId: string, signal?: AbortSignal): Promise<PlatformNetwork[]>;
    inspect(
      ref: EngineRef,
      signal?: AbortSignal,
    ): Promise<{ network: PlatformNetwork; inspect: EngineInspect }>;
    remove(ref: EngineRef, signal?: AbortSignal): Promise<void>;
    detach(
      ref: EngineRef,
      containerId: string,
      signal?: AbortSignal,
    ): Promise<NetworkMembership>;
    /**
     * Attaches an ordinary container as well. Refuses every network that a
     * Rebroid manages, and an address the network cannot give.
     */
    connect(
      ref: EngineRef,
      containerId: string,
      connection: NetworkConnection,
      signal?: AbortSignal,
    ): Promise<NetworkMembership>;
  };
  volumes: {
    list(hostId: string, signal?: AbortSignal): Promise<InventoryVolume[]>;
    inspect(
      ref: EngineRef,
      signal?: AbortSignal,
    ): Promise<{ volume: InventoryVolume; inspect: EngineInspect }>;
    /** Removes the volume with its data. */
    remove(ref: EngineRef, signal?: AbortSignal): Promise<void>;
    /**
     * Reads every file of up to `maxMeasuredVolumes` volumes, which can take
     * many minutes. One missing from the answer was not reached. Without names
     * it only says whether it can measure, and is refused when it cannot. The
     * signal stops it.
     */
    measureSizes(
      hostId: string,
      names: string[],
      signal?: AbortSignal,
    ): Promise<VolumeSizeResult[]>;
  };
  system: {
    info(hostId: string, signal?: AbortSignal): Promise<EngineInfo>;
    security(hostId: string, signal?: AbortSignal): Promise<EngineSecurity>;
    /** What a clean-up of the build cache would remove. Null for an engine without one, as Podman. */
    unusedBuildCache(
      hostId: string,
      age: BuildCacheAge,
      signal?: AbortSignal,
    ): Promise<{ count: number; sizeBytes: number } | null>;
    /**
     * Also removes what several builds share. The engine keeps what a build uses
     * right now. Null for an engine without a build cache.
     */
    pruneBuildCache(
      hostId: string,
      age: BuildCacheAge,
      signal?: AbortSignal,
    ): Promise<{ freedBytes: number } | null>;
  };
}
