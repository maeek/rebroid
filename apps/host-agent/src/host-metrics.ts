import { join } from "node:path";
import {
  type AgentLog,
  type AgentService,
  servedOperation,
  type ServedOperation,
} from "@rebroid/agent-protocol";
import {
  defaultMetricSampleSeconds,
  type MetricRange,
} from "@rebroid/core/contracts/metric-values";
import {
  updateMetricSettingsSchema,
  type MetricSettings,
} from "@rebroid/core/contracts/metrics";
import {
  HOST_SERVICE,
  type HostServiceOperation,
  hostServiceOperations,
} from "@rebroid/core/host-metrics/agent-operations";
import { HostRecorder } from "@rebroid/core/host-metrics/host-recorder";
import type { readHost } from "@rebroid/core/host-metrics/read-host";
import {
  ContainerRecorder,
  type ContainerSource,
} from "@rebroid/core/metric-history/container-recorder";
import {
  MachineRecorder,
  type MachineSource,
} from "@rebroid/core/metric-history/machine-recorder";
import { openMetricFile } from "@rebroid/core/metric-history/metric-file";
import { readStateFile, writeStateFile } from "./identity-file";

const FILE = "metrics.sqlite";
const SETTINGS_FILE = "metric-settings.json";

/** What an administrator chose in the console, or what this host was started with until then. */
export const readMetricSettings = async (
  stateDir: string,
  retentionDays: number,
  log: AgentLog,
): Promise<MetricSettings> => {
  const saved = await readStateFile(
    join(stateDir, SETTINGS_FILE),
    updateMetricSettingsSchema,
  ).catch((error: unknown) => {
    log.warn("The settings of the history could not be read", { err: error });
    return null;
  });
  return (
    saved ?? {
      keepHistory: true,
      sampleSeconds: defaultMetricSampleSeconds,
      retentionDays,
    }
  );
};

/** A history that cannot be kept does not stop the agent: it then lasts until the agent stops. */
const openHistory = (stateDir: string, log: AgentLog) => {
  try {
    return openMetricFile(join(stateDir, FILE));
  } catch (error) {
    log.warn("The history of resources is not kept: its file does not open", {
      file: join(stateDir, FILE),
      err: error,
    });
    return openMetricFile(":memory:");
  }
};

/** Warns when measuring begins to fail, and not each time while it does. */
const warnOnce = (log: AgentLog, message: string) => {
  let isKnown = false;
  // What went wrong may quote the engine, so only the kind of error is told.
  return (error: unknown) => {
    const kind = error instanceof Error ? error.name : "unknown";
    log[isKnown ? "debug" : "warn"](message, { kind });
    isKnown = true;
  };
};

export interface HostMetricsOptions {
  hostId: string;
  stateDir: string;
  settings: MetricSettings;
  /** The container engine. Null on a host without one. */
  containers: ContainerSource | null;
  /** The libvirt. It has nothing to measure on a host without one. */
  machines: MachineSource;
  log: AgentLog;
  read?: typeof readHost;
}

/**
 * What the host, its containers and its virtual machines use and used. The
 * agent measures them by itself and keeps the history in its own state, so it
 * has no gap from a time when Rebroid was away. Every agent serves the host,
 * which needs no more than `/proc` and `/sys`.
 */
export const hostMetrics = ({
  hostId,
  stateDir,
  settings: initial,
  containers,
  machines: libvirt,
  log,
  read,
}: HostMetricsOptions) => {
  const history = openHistory(stateDir, log);
  let settings = initial;
  const current = () => settings;
  const host = new HostRecorder(history, current, read && (() => read()));
  const engine =
    containers && new ContainerRecorder(history, current, containers);
  const machines = new MachineRecorder(history, current, libvirt);
  const stops: (() => void)[] = [];

  const answers: Record<
    HostServiceOperation,
    (...args: never[]) => Promise<unknown>
  > = {
    "host.metrics": (_host: string, range: MetricRange) => host.metrics(range),
    "host.containerMetrics": async (
      _host: string,
      name: string,
      range: MetricRange,
    ) => {
      if (!engine) throw new Error("This host serves no containers.");
      return engine.metrics(name, range);
    },
    "host.machineMetrics": (_host: string, uuid: string, range: MetricRange) =>
      machines.metrics(uuid, range),
    "host.containerUsage": async () => engine?.usage() ?? [],
    "host.configureMetrics": async (_host: string, next: MetricSettings) => {
      // Saved first, or a restart would drop what the choice keeps.
      await writeStateFile(stateDir, SETTINGS_FILE, next);
      settings = next;
      return null;
    },
  };
  const service: AgentService = {
    name: HOST_SERVICE,
    operations: Object.fromEntries(
      Object.entries(hostServiceOperations).map(
        ([name, spec]): [string, ServedOperation] => [
          name,
          servedOperation(
            spec,
            answers[name as HostServiceOperation] as (
              ...args: unknown[]
            ) => Promise<unknown>,
            (first) => first === hostId,
          ),
        ],
      ),
    ),
    // The reason may name a path of the host, which is nobody's business elsewhere.
    encodeError: () => ({
      type: "HostMetricsError",
      message: "The host could not read its measurements.",
    }),
  };

  return {
    service,
    host,
    engine,
    machines,
    start() {
      stops.push(
        host.start(warnOnce(log, "The host was not measured")),
        ...(engine
          ? [engine.start(warnOnce(log, "The containers were not measured"))]
          : []),
        machines.start(warnOnce(log, "The virtual machines were not measured")),
      );
    },
    stop() {
      for (const stop of stops.splice(0)) stop();
      history.close();
    },
  };
};
