import type { Duplex } from 'node:stream';
import type {
  ContainerResourceUsage,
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

export interface NetworkDetachment {
  /** The full ids. */
  networkId: string;
  containerId: string;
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
    /** The signal also ends the stream. */
    openLogs(
      ref: EngineRef,
      request: ContainerLogRequest,
      signal?: AbortSignal,
    ): Promise<OpenedContainerLogs>;
    start(ref: EngineRef, signal?: AbortSignal): Promise<void>;
    stop(ref: EngineRef, signal?: AbortSignal): Promise<void>;
    remove(
      ref: EngineRef,
      options: { force: boolean },
      signal?: AbortSignal,
    ): Promise<void>;
  };
  images: {
    list(hostId: string, signal?: AbortSignal): Promise<PlatformImage[]>;
    inspect(
      ref: EngineRef,
      signal?: AbortSignal,
    ): Promise<{ image: PlatformImage; inspect: EngineInspect }>;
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
    ): Promise<NetworkDetachment>;
  };
  volumes: {
    list(hostId: string, signal?: AbortSignal): Promise<InventoryVolume[]>;
    inspect(
      ref: EngineRef,
      signal?: AbortSignal,
    ): Promise<{ volume: InventoryVolume; inspect: EngineInspect }>;
    /** Removes the volume with its data. */
    remove(ref: EngineRef, signal?: AbortSignal): Promise<void>;
  };
  system: {
    info(hostId: string, signal?: AbortSignal): Promise<EngineInfo>;
  };
}
