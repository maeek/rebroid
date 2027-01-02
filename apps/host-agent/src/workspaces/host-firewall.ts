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
  }
  const kept = (await readFile(path, "utf8")).trim();
  // Another agent, which this one replaces, may be writing it now.
  if (!kept) throw new Error("The secret of the firewall service is empty.");
  return kept;
};

/**
 * The firewall service beside this agent: a container of its own with the
 * rights to change the host's rules, which shares `directory` with the agent.
 */
export class HostFirewall {
  private sharedSecret: Promise<string> | null = null;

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
    return askFirewall(
      {
        endpoint: join(this.directory, "agent.sock"),
        timeoutMs: TIMEOUT_MS,
        sharedSecret: await this.secret(),
      },
      request,
    );
  }

  /** Obtained once for all that ask at the same time, and again after a failure. */
  private async secret(): Promise<string> {
    const obtaining = (this.sharedSecret ??= obtainSecret(
      join(this.directory, "secret"),
    ));
    try {
      return await obtaining;
    } catch (error) {
      if (this.sharedSecret === obtaining) this.sharedSecret = null;
      throw error;
    }
  }
}
