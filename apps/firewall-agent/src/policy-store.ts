import { randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import {
  type FirewallPolicy,
  validatePolicies,
} from "@rebroid/core/firewall/policy";

export interface FirewallPolicyState {
  policies: Map<string, FirewallPolicy>;
  removals: Map<string, number>;
  revisions: Map<string, number>;
  lastReconciledAt: number | null;
  /**
   * Whether policy routing may be on the host: set before routed policies are installed, cleared
   * once policies without routing are. Routing is neither read nor cleaned up while it is false.
   */
  egressRoutingInstalled: boolean;
}

interface StoredPolicyState {
  policies: FirewallPolicy[];
  removals: [string, number][];
  revisions: [string, number][];
  lastReconciledAt: number | null;
  /** Missing in state saved before egress routing. */
  egressRoutingInstalled?: boolean;
}

export class FirewallPolicyStore {
  private state: FirewallPolicyState = {
    policies: new Map(),
    removals: new Map(),
    revisions: new Map(),
    lastReconciledAt: null,
    egressRoutingInstalled: false,
  };

  constructor(private readonly statePath: string) {}

  load() {
    if (!existsSync(this.statePath)) return this.snapshot();
    const stored = JSON.parse(
      readFileSync(this.statePath, "utf8"),
    ) as StoredPolicyState | null;
    if (
      !Array.isArray(stored?.policies) ||
      !Array.isArray(stored.removals) ||
      !Array.isArray(stored.revisions) ||
      (stored.lastReconciledAt !== null &&
        (!Number.isSafeInteger(stored.lastReconciledAt) ||
          stored.lastReconciledAt < 0)) ||
      (stored.egressRoutingInstalled !== undefined &&
        typeof stored.egressRoutingInstalled !== "boolean") ||
      [...stored.removals, ...stored.revisions].some(
        (entry) =>
          !Array.isArray(entry) ||
          typeof entry[0] !== "string" ||
          !Number.isSafeInteger(entry[1]) ||
          entry[1] < 0,
      )
    ) {
      throw new Error("Invalid persisted firewall policy state.");
    }
    const policies = validatePolicies(stored);
    this.state = {
      policies,
      removals: new Map(stored.removals),
      revisions: new Map(stored.revisions),
      lastReconciledAt: stored.lastReconciledAt,
      egressRoutingInstalled:
        stored.egressRoutingInstalled ??
        [...policies.values()].some((policy) => policy.egress),
    };
    return this.snapshot();
  }

  snapshot(): FirewallPolicyState {
    return structuredClone(this.state);
  }

  save(next: FirewallPolicyState, beforeCommit?: () => void) {
    const committed = structuredClone(next);
    const stored: StoredPolicyState = {
      policies: [...committed.policies.values()],
      removals: [...committed.removals],
      revisions: [...committed.revisions],
      lastReconciledAt: committed.lastReconciledAt,
      egressRoutingInstalled: committed.egressRoutingInstalled,
    };
    mkdirSync(dirname(this.statePath), { recursive: true });
    const temporaryPath = `${this.statePath}.${randomUUID()}.tmp`;
    const descriptor = openSync(temporaryPath, "wx", 0o600);
    try {
      try {
        writeFileSync(descriptor, JSON.stringify(stored));
        fsyncSync(descriptor);
      } finally {
        closeSync(descriptor);
      }
      beforeCommit?.();
      renameSync(temporaryPath, this.statePath);
    } catch (error) {
      try {
        unlinkSync(temporaryPath);
      } catch {
        // The temporary file may not exist; the original error is the one to report.
      }
      throw error;
    }
    this.state = committed;
  }
}
