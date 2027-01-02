import { randomBytes } from "node:crypto";
import { access, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  askFirewall,
  type FirewallRequest,
  firewallRequests,
} from "@rebroid/core/firewall/agent-client";
import type { FirewallAgentPolicy } from "@rebroid/core/firewall/policy";

const TIMEOUT_MS = 10_000;

const isThere = async (path: string) => {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
};

/** The secret of the service, made on the first call and kept in the volume that the two share. */
const obtainSecret = async (path: string): Promise<string> => {
  const made = randomBytes(32).toString("hex");
  try {
    await writeFile(path, made, { mode: 0o600, flag: "wx" });
    return made;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    return (await readFile(path, "utf8")).trim();
  }
};

/**
 * The firewall service beside this agent: a container of its own with the
 * rights to change the host's rules, which shares `directory` with the agent.
 */
export class HostFirewall {
  private sharedSecret: string | null = null;

  constructor(private readonly directory: string) {}

  /** Whether the service was set up with the agent. */
  isInstalled(): Promise<boolean> {
    return isThere(this.directory);
  }

  async isReady(): Promise<boolean> {
    try {
      return (await this.ask(firewallRequests.health())).ok === true;
    } catch {
      return false;
    }
  }

  /** Installs the rules of a container, or fails. */
  async apply(id: string, policy: FirewallAgentPolicy) {
    await this.change(firewallRequests.apply(id, policy));
  }

  async remove(id: string) {
    await this.change(firewallRequests.remove(id));
  }

  /** `policies` is all there is. The service removes the rules of everything else. */
  async reconcile(
    policies: (FirewallAgentPolicy & { applicationId: string })[],
    startedAt: number,
  ) {
    await this.change(firewallRequests.reconcile(policies, startedAt));
  }

  private async change(request: FirewallRequest) {
    const { status } = await this.ask(request);
    if (status !== "applied" && status !== "unchanged")
      throw new Error("The firewall service did not acknowledge the change.");
  }

  private async ask(request: FirewallRequest) {
    this.sharedSecret ??= await obtainSecret(join(this.directory, "secret"));
    return askFirewall(
      {
        endpoint: join(this.directory, "agent.sock"),
        timeoutMs: TIMEOUT_MS,
        sharedSecret: this.sharedSecret,
      },
      request,
    );
  }
}
