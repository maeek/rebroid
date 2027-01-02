import { existsSync, readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { hostname } from "node:os";
import type { AgentLog, AgentService } from "@rebroid/agent-protocol";
import type { ContainerSource } from "@rebroid/core/metric-history/container-recorder";
import type { EngineGuard, LocalEngine } from "@rebroid/engine-adapter";
import {
  EngineError,
  type EnginePorts,
  resourceLabels,
} from "@rebroid/engine-adapter/contracts";

/** Shorter than what Rebroid waits for an answer. */
const READ_TIMEOUT_MS = 20_000;
const PULL_TIMEOUT_MS = 600_000;

const managedRefusal =
  "A Rebroid manages this resource, so it cannot be changed through the host's agent.";
const ownRefusal = "The host agent cannot change its own container.";
const noVolumeHelper =
  "Volume sizes cannot be measured on this host, because its agent does not find the container it runs in. It measures with the image of its own container.";
const unknownRefusal =
  "The host agent cannot tell which container it runs in, so it changes no containers and networks.";

/** What the agent can tell about the place it runs in. */
export const ownSurroundings = {
  inContainer: () =>
    existsSync("/.dockerenv") || existsSync("/run/.containerenv"),
  mountInfo: () => {
    try {
      return readFileSync("/proc/self/mountinfo", "utf8");
    } catch {
      return "";
    }
  },
};

/** `ownRefusalOf` says why the container with this full id must stay as it is. */
const agentGuard = (
  ownRefusalOf: (containerId: string) => string | null,
): EngineGuard => ({
  container: ({ Id }) => ownRefusalOf(Id),
  networkDetach: (_network, { Id }) => ownRefusalOf(Id),
  labelled: (labels) =>
    labels[resourceLabels.managed] === "true" ? managedRefusal : null,
});

/** The guard is not told that a resource is a network, so its removal is refused here. */
const withoutNetworkRemoval = (ports: EnginePorts): EnginePorts => ({
  ...ports,
  networks: {
    ...ports.networks,
    remove: () => Promise.reject(new EngineError("refused", unknownRefusal)),
  },
});

const isSocket = async (path: string): Promise<boolean> => {
  try {
    return (await stat(path)).isSocket();
  } catch {
    return false;
  }
};

/**
 * The container engine behind the socket at `dockerSocketPath`, as Rebroid may
 * use it. Null when there is no socket, which is how a host without Docker is
 * set up. An engine that is down is served and called unreachable.
 */
export const localEngineOf = async (
  { dockerSocketPath }: { dockerSocketPath: string },
  hostId: string,
  log: AgentLog,
  surroundings: typeof ownSurroundings = ownSurroundings,
): Promise<{
  service: AgentService;
  engine: LocalEngine;
  containers: ContainerSource;
  /** Waits for a container that is being replaced, but no longer than this. */
  drain(timeoutMs: number): Promise<void>;
  stop(): void;
} | null> => {
  if (!(await isSocket(dockerSocketPath))) {
    log.info("Docker is not served: there is no socket at its path", {
      path: dockerSocketPath,
    });
    return null;
  }
  // The engine's client would prefer it to the socket.
  delete process.env.DOCKER_HOST;
  // Only an agent that serves an engine loads the client, which brings SSH along.
  const {
    engineAgentService,
    LocalEngine,
    localEnginePorts,
    ownContainerIdFromMounts,
  } = await import("@rebroid/engine-adapter");

  // Its log lines name what is changed and quote the engine, so they stay unwritten.
  const engine = new LocalEngine({
    socketPath: dockerSocketPath,
    requestTimeoutMs: READ_TIMEOUT_MS,
    limits: {
      slowRequestWarningMs: READ_TIMEOUT_MS,
      maxConcurrentReads: 8,
      longOperationTimeoutMs: PULL_TIMEOUT_MS,
      maxConcurrentLongOperations: 4,
    },
    // Its own, or a Rebroid on the same engine would take its helpers for leftovers.
    resourcePrefix: `rebroid-agent-${hostId.slice(0, 8)}`,
    hostname: hostname(),
  });
  const ownId = ownContainerIdFromMounts(surroundings.mountInfo());
  const isLost = ownId === null && surroundings.inContainer();
  if (isLost) log.warn(unknownRefusal);
  const local = localEnginePorts({
    hostId,
    engine,
    guard: agentGuard((id) => {
      if (isLost) return unknownRefusal;
      return id === ownId ? ownRefusal : null;
    }),
    ownContainerId: ownId,
    volumeSizeHelper: {
      image: async () => {
        if (ownId === null) return null;
        const { Image } = await engine.read(
          (signal) =>
            engine.docker.getContainer(ownId).inspect({ abortSignal: signal }),
          "Inspect the agent's container",
        );
        return Image;
      },
      missing: noVolumeHelper,
    },
  });
  const ports = isLost ? withoutNetworkRemoval(local) : local;
  return {
    service: engineAgentService({ hostId, engine, ports, log }),
    engine,
    containers: {
      list: () => ports.containers.list(hostId),
      measure: () => ports.containers.usage(hostId),
    },
    drain: (timeoutMs) => engine.drain(timeoutMs),
    stop: () => engine.stop(),
  };
};
