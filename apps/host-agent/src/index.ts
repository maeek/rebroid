import { type AgentLog, hostIdOf, runAgent } from "@rebroid/agent-protocol";
import type { LocalEngine } from "@rebroid/engine-adapter";
import {
  createLocalLibvirt,
  DirectGuestSockets,
  libvirtAgentService,
  useAdapterLog,
} from "@rebroid/libvirt-adapter";
import { hostAgentConfig } from "./config";
import { localEngineOf } from "./engine";
import { hostMetrics, readMetricSettings } from "./host-metrics";
import { obtainIdentity } from "./identity";
import { createLog } from "./log";
import { hasContainerNetwork, remoteDesktopsService } from "./remote-desktops";

/** Runs container workspaces on the engine of this host. Only an agent that serves an engine loads it. */
const workspacesOn = async (
  hostId: string,
  engine: LocalEngine,
  firewallDir: string,
  log: AgentLog,
) => {
  const { HostFirewall } = await import("./workspaces/host-firewall.js");
  const { HostWorkspaces } = await import("./workspaces/host-workspaces.js");
  const { workspacesService } =
    await import("./workspaces/workspaces-service.js");
  const workspaces = new HostWorkspaces({
    engine,
    firewall: new HostFirewall(firewallDir),
    log,
    isIsolated: hasContainerNetwork,
  });
  workspaces.start().catch((err: unknown) => {
    log.error("The firewall of the containers is not looked after", { err });
  });
  return {
    service: workspacesService(hostId, workspaces),
    stop: () => workspaces.stop(),
  };
};

/** Docker kills after 10 s, unless it is told to wait, as when updating. */
const STOP_GRACE_MS = 25_000;
/** For a container that is being replaced. The rest is quick when nothing else runs. */
const DRAIN_MS = 60_000;
/** EX_CONFIG: a restart does not help. */
const NOT_CONFIGURED = 78;

const main = async (): Promise<void> => {
  const config = hostAgentConfig();
  const log = createLog(config.logLevel);
  useAdapterLog(log);

  const stopping = new AbortController();
  const stop = () => {
    if (stopping.signal.aborted) process.exit(1);
    stopping.abort();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  const { signal } = stopping;

  const identity = await obtainIdentity(config, log, signal);
  if (!identity) {
    log.error(
      "This host is not enrolled. Set REBROID_AGENT_TOKEN to an enrolment token.",
    );
    process.exitCode = NOT_CONFIGURED;
    return;
  }
  const hostId = hostIdOf(identity.certificate);
  const engine = await localEngineOf(config, hostId, log);
  signal.throwIfAborted();
  log.info("Starting", { hostId, version: config.version });
  const host = createLocalLibvirt({
    hostId,
    socketDir: config.socketDir,
    consoleSocketDirs: config.consoleSocketDirs,
    guestSockets: new DirectGuestSockets(),
    consoleVideo: config.consoleVideo,
  });
  host.start();
  const metrics = hostMetrics({
    hostId,
    stateDir: config.stateDir,
    settings: await readMetricSettings(
      config.stateDir,
      config.metricsRetentionDays,
      log,
    ),
    containers: engine?.containers ?? null,
    machines: {
      // Libvirt is away on a host without it, which is no failure to measure.
      measure: async () =>
        host.state().state === "connected"
          ? host.ports.inventory.listMachineStats(hostId)
          : [],
    },
    log,
  });
  metrics.start();
  const workspaces =
    engine &&
    (await workspacesOn(hostId, engine.engine, config.firewallDir, log));
  const agent = runAgent({
    identity,
    version: config.version,
    services: [
      metrics.service,
      libvirtAgentService(host),
      remoteDesktopsService({ hostId, rebroid: identity.address, log }),
      ...(engine ? [engine.service] : []),
      ...(workspaces ? [workspaces.service] : []),
    ],
    log,
  });
  await new Promise((resolve) => signal.addEventListener("abort", resolve));
  log.info("Stopping");
  // First, because a container that is being replaced may be off right now.
  await engine?.drain(DRAIN_MS);
  await agent.stop(STOP_GRACE_MS);
  metrics.stop();
  workspaces?.stop();
  engine?.stop();
  await host.stop();
  process.exit(0);
};

main().catch((error: unknown) => {
  if (error instanceof Error && error.name === "AbortError") process.exit(0);
  createLog("error").error("The agent stopped", { err: error });
  process.exit(1);
});
