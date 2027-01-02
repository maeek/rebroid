import type { Duplex } from "node:stream";
import { freemem } from "node:os";
import type { AgentLog } from "@rebroid/agent-protocol";
import type {
  WorkspaceHostContainer,
  WorkspaceHostErrorCode,
  WorkspaceHostPolicy,
  WorkspaceHostProblem,
  WorkspaceHostState,
  WorkspaceHostStatus,
} from "@rebroid/core/container-workspaces/agent-operations";
import {
  workspaceContainerSpec,
  workspaceStreamPort,
} from "@rebroid/core/container-workspaces/container";
import {
  workspaceKind,
  workspaceResourceNames,
} from "@rebroid/core/container-workspaces/naming";
import { workspaceNetworkOf } from "@rebroid/core/container-workspaces/network";
import {
  digestOf,
  selkiesVersionOf,
} from "@rebroid/core/container-workspaces/own-image";
import type { FirewallAgentPolicy } from "@rebroid/core/firewall/policy";
import { dial, type Dial } from "@rebroid/core/relay/dial";
import {
  ContainerLifecycle,
  ImagePulls,
  type LocalEngine,
  ManagedContainers,
} from "@rebroid/engine-adapter";
import {
  EngineError,
  isRuntimeOf,
  managedOwnerOf,
  resourceLabels,
  SubnetInUseError,
} from "@rebroid/engine-adapter/contracts";
import { z } from "zod";
import type { HostFirewall } from "./host-firewall";

const mebibyte = 1024 ** 2;
const stopSeconds = 10;
/** How often the firewall gets the whole inventory again, and how soon after that failed. */
const reconcileEveryMs = 5 * 60_000;
const retryAfterMs = 30_000;

/** What the container may connect to, and where it is: all that its rules need, also while Rebroid is away. */
const policyLabel = "com.rebroid.workspace-policy";
const policyLabelSchema = z.object({
  address: z.ipv4(),
  allowInternet: z.boolean(),
  allowCidrs: z.array(z.string()),
});

const problems: Record<WorkspaceHostProblem, string> = {
  not_on_host_network:
    "The host agent is not on the network of its host, so it does not reach the containers it would start.",
  no_firewall:
    "No firewall service runs beside the host agent, so nothing would limit what the container connects to.",
  firewall_unavailable:
    "The firewall service beside the host agent does not answer, so nothing would limit what the container connects to.",
  engine_unavailable: "The container engine is unavailable.",
};

export class WorkspaceHostError extends Error {
  override name = "WorkspaceHostError";

  constructor(
    readonly code: WorkspaceHostErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

const problemError = (problem: WorkspaceHostProblem, cause?: unknown) =>
  new WorkspaceHostError(problem, problems[problem], { cause });

interface FoundContainer {
  id: string;
  containerId: string;
  name: string;
  running: boolean;
  /** Null for one whose rules cannot be known, which never starts. */
  policy: z.output<typeof policyLabelSchema> | null;
}

const policyOf = (label: string | undefined) => {
  try {
    return policyLabelSchema.safeParse(JSON.parse(label ?? "")).data ?? null;
  } catch {
    return null;
  }
};

const rulesOf = (
  { containerId, policy }: FoundContainer,
  generation: number,
): FirewallAgentPolicy | null =>
  policy && {
    containerId,
    containerIp: policy.address,
    enabled: true,
    allowCidrs: policy.allowCidrs,
    ...(policy.allowInternet && { allowInternet: true }),
    blockHost: true,
    generation,
  };

interface HostWorkspacesOptions {
  engine: LocalEngine;
  firewall: HostFirewall;
  log: AgentLog;
  isIsolated: () => boolean;
  dial?: Dial;
}

/**
 * The container workspaces that this host runs for Rebroid. The agent finds
 * them by their labels and keeps nothing else about them, so it takes up where
 * an earlier one stopped. It decides by itself what limits a container and
 * starts none whose firewall rules are not in place.
 */
export class HostWorkspaces {
  private readonly containers: ManagedContainers;
  private readonly pulls: ImagePulls;
  private readonly changes = new Map<string, Promise<unknown>>();
  private readonly dial: Dial;
  private reconciling?: NodeJS.Timeout;
  private stopped = false;

  constructor(private readonly options: HostWorkspacesOptions) {
    const { engine } = options;
    this.dial = options.dial ?? dial;
    this.pulls = new ImagePulls(engine);
    this.containers = new ManagedContainers(
      engine,
      new ContainerLifecycle(engine),
      async (image) => {
        if (!(await this.hasImage(image)))
          throw new EngineError("not-found", "The host lacks this image.");
      },
    );
  }

  // ---- the firewall while Rebroid may be away ----

  /** Gives the firewall service the rules of every container, now and then again. */
  async start() {
    if (!(await this.options.firewall.isInstalled())) return;
    await this.keepReconciling();
  }

  private async keepReconciling() {
    const done = await this.reconcile();
    if (this.stopped) return;
    this.reconciling = setTimeout(
      () => {
        this.keepReconciling().catch(() => {
          // It never fails: it logs what went wrong and tries again.
        });
      },
      done ? reconcileEveryMs : retryAfterMs,
    );
    this.reconciling.unref();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.reconciling);
  }

  /** Also covers containers that do not run, in case something else starts them. */
  private async reconcile(): Promise<boolean> {
    const { firewall, log } = this.options;
    // Taken first, so that what starts meanwhile keeps its rules.
    const startedAt = Date.now();
    try {
      const found = await this.list();
      await firewall.reconcile(
        found.flatMap((container) => {
          const rules = rulesOf(container, startedAt);
          return rules ? [{ applicationId: container.id, ...rules }] : [];
        }),
        startedAt,
      );
      return true;
    } catch (err) {
      log.warn("The firewall did not get the rules of the containers", { err });
      return false;
    }
  }

  // ---- what there is ----

  async status(): Promise<WorkspaceHostStatus> {
    const memory = await this.memory();
    return {
      problem: memory ? await this.problem() : "engine_unavailable",
      memory: memory ?? { totalMb: null, freeMb: null },
      timeZone:
        process.env.TZ?.trim() ||
        Intl.DateTimeFormat().resolvedOptions().timeZone ||
        "UTC",
    };
  }

  async list(): Promise<FoundContainer[]> {
    const { engine } = this.options;
    const all = await engine.read(
      (signal) =>
        engine.docker.listContainers({
          abortSignal: signal,
          all: true,
          filters: {
            label: [
              `${resourceLabels.managed}=true`,
              `${resourceLabels.prefix}=${engine.resourcePrefix}`,
            ],
          },
        }),
      "List the containers of workspaces",
    );
    return all.flatMap(({ Id, Names, State, Labels }) => {
      const owner = managedOwnerOf(Labels);
      if (owner?.kind !== workspaceKind || !isRuntimeOf(Labels, owner))
        return [];
      return {
        id: owner.id,
        containerId: Id,
        name: Names[0]?.replace(/^\//, "") ?? "",
        running: State === "running" || State === "paused",
        policy: policyOf(Labels[policyLabel]),
      };
    });
  }

  async inspect(id: string): Promise<WorkspaceHostState | null> {
    const state = await this.containers.inspect(this.ownerOf(id));
    if (!state) return null;
    const { containerId, startedAt, running, env } = state;
    return { containerId, startedAt, running, env };
  }

  // ---- images ----

  async startPull(image: string) {
    return (await this.hasImage(image)) ? null : this.pulls.start(image);
  }

  pullProgress(id: string) {
    return { phase: this.pulls.progress(id).phase };
  }

  async describeImage(reference: string) {
    const { engine } = this.options;
    const image = engine.docker.getImage(reference);
    const [inspect, history] = await Promise.all([
      engine.read(() => image.inspect(), `Inspect image ${reference}`),
      engine.read(
        () => image.history(),
        `Read the history of image ${reference}`,
      ),
    ]);
    const steps = (history as { CreatedBy?: string }[]).map(
      ({ CreatedBy }) => CreatedBy ?? "",
    );
    return {
      digest: digestOf(inspect, reference),
      selkiesVersion: selkiesVersionOf(inspect, steps),
    };
  }

  // ---- changes ----

  createNetwork(id: string, subnet: string): Promise<boolean> {
    return this.change(id, async () => {
      const { gateway } = workspaceNetworkOf(subnet);
      const { network: name } = this.namesOf(id);
      try {
        await this.containers.createNetwork(this.ownerOf(id), {
          name,
          subnet,
          gateway,
        });
        return true;
      } catch (error) {
        if (error instanceof SubnetInUseError) return false;
        throw error;
      }
    });
  }

  create({
    subnet,
    keepsHome,
    policy,
    ...container
  }: WorkspaceHostContainer): Promise<string> {
    const { id } = container;
    return this.change(id, async () => {
      const names = this.namesOf(id);
      const { address } = workspaceNetworkOf(subnet);
      const homeVolume = keepsHome ? names.keptHome : names.temporaryHome;
      await this.containers.createVolume(this.ownerOf(id), homeVolume);
      return this.containers.create(
        workspaceContainerSpec({
          ...container,
          name: names.network,
          address,
          homeVolume,
          labels: { [policyLabel]: this.labelOf(address, policy) },
        }),
      );
    });
  }

  /**
   * Installs the rules of the container's fixed address before it starts, so
   * that it never runs without them. One that does not get that address is
   * stopped again.
   */
  run(id: string): Promise<null> {
    return this.change(id, async () => {
      const problem = await this.problem();
      if (problem) throw problemError(problem);
      const found = (await this.list()).find((each) => each.id === id);
      if (!found)
        throw new WorkspaceHostError(
          "not_found",
          "The workspace has no container.",
        );
      const rules = rulesOf(found, Date.now());
      if (!rules)
        throw new WorkspaceHostError(
          "refused",
          "The container does not say what it may connect to.",
        );
      try {
        await this.options.firewall.apply(id, rules);
      } catch (error) {
        throw problemError("firewall_unavailable", error);
      }
      const owner = this.ownerOf(id);
      await this.containers.start(owner);
      const state = await this.containers.inspect(owner);
      if (state?.running && state.address !== rules.containerIp) {
        await this.containers.stop(owner, 0);
        throw new WorkspaceHostError(
          "failed",
          "The container did not get the address that its firewall rules are for.",
        );
      }
      return null;
    });
  }

  halt(id: string): Promise<null> {
    return this.change(id, async () => {
      await this.containers.stop(this.ownerOf(id), stopSeconds);
      return null;
    });
  }

  clear(id: string): Promise<null> {
    return this.change(id, async () => {
      const owner = this.ownerOf(id);
      // A removal alone would kill the programs before they save.
      await this.containers.stop(owner, stopSeconds);
      await this.containers.remove(owner);
      await this.containers.removeNetwork(owner);
      // Rules go last, so that the container is never without them. Ones that stay go with the next inventory.
      const { firewall, log } = this.options;
      if (await firewall.isInstalled())
        await firewall.remove(id).catch((err: unknown) => {
          log.warn("The rules of a removed container are still there", { err });
        });
      return null;
    });
  }

  removeHome(id: string, home: "kept" | "temporary"): Promise<null> {
    return this.change(id, async () => {
      const { keptHome, temporaryHome } = this.namesOf(id);
      await this.containers.removeVolume(
        this.ownerOf(id),
        home === "kept" ? keptHome : temporaryHome,
      );
      return null;
    });
  }

  /** Bytes to and from the screen's server of a running workspace. */
  async connect(id: string, signal: AbortSignal): Promise<Duplex> {
    if (this.options.isIsolated()) throw problemError("not_on_host_network");
    const state = await this.containers.inspect(this.ownerOf(id));
    if (!state?.running || !state.address)
      throw new WorkspaceHostError("not_found", "The workspace does not run.");
    return this.dial(state.address, workspaceStreamPort, signal);
  }

  // ---- helpers ----

  private ownerOf(id: string) {
    return { kind: workspaceKind, id };
  }

  private namesOf(id: string) {
    return workspaceResourceNames(this.options.engine.resourcePrefix, id);
  }

  private labelOf(address: string, policy: WorkspaceHostPolicy) {
    return JSON.stringify({ address, ...policy });
  }

  /** What keeps workspaces from starting, apart from an engine that is down. */
  private async problem(): Promise<WorkspaceHostProblem | null> {
    const { firewall, isIsolated } = this.options;
    if (isIsolated()) return "not_on_host_network";
    if (!(await firewall.isInstalled())) return "no_firewall";
    return (await firewall.isReady()) ? null : "firewall_unavailable";
  }

  private async memory() {
    const { engine } = this.options;
    try {
      const { MemTotal } = (await engine.read(
        () => engine.docker.info(),
        "Read the memory of the host",
      )) as { MemTotal?: number };
      return {
        totalMb: MemTotal ? Math.floor(MemTotal / mebibyte) : null,
        freeMb: Math.floor(freemem() / mebibyte),
      };
    } catch {
      return null;
    }
  }

  private async hasImage(reference: string) {
    const { engine } = this.options;
    try {
      await engine.read(
        () => engine.docker.getImage(reference).inspect(),
        `Inspect image ${reference}`,
      );
      return true;
    } catch (error) {
      if (engine.isDockerNotFound(error)) return false;
      throw error;
    }
  }

  /** One change of a workspace at a time, also when the answer of an earlier one was lost. */
  private async change<T>(id: string, work: () => Promise<T>): Promise<T> {
    const before = this.changes.get(id);
    const current = (async () => {
      await before?.catch(() => {
        // Who asked for it hears of its failure.
      });
      return work();
    })();
    this.changes.set(id, current);
    try {
      return await current;
    } finally {
      if (this.changes.get(id) === current) this.changes.delete(id);
    }
  }
}
