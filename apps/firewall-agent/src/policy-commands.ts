import {
  assertCompatibleEgress,
  type FirewallPolicy,
} from "@rebroid/core/firewall/policy";
import { routedPolicies, type EgressRoutingSupport } from "./egress-routing";
import { PartialFirewallUpdateError, type FirewallAdapter } from "./firewall";
import type { FirewallPolicyState, FirewallPolicyStore } from "./policy-store";

// Policy IDs cannot contain JSON punctuation, so scoped and app-wide removals share the store.
const containerRemovalKey = (id: string, containerId: string) =>
  JSON.stringify([id, containerId]);

export type FirewallPolicyRecovery =
  | { commands: FirewallPolicyCommands; adapterName: string }
  | { commands?: never; adapterName?: string; error: unknown };

export const firewallRecoveryPendingMessage =
  "Firewall rules could not be restored from committed policy state.";

export class FirewallPolicyRecoveryPendingError extends Error {
  constructor(cause: unknown) {
    super(firewallRecoveryPendingMessage, { cause });
  }
}

/**
 * Restores committed rules at startup and keeps retrying with backoff until it succeeds, so a
 * transient failure (the xtables lock, the engine still creating its chains) does not leave the
 * agent unavailable until someone restarts it. Kernel rules from an earlier run stay in place meanwhile.
 */
export const keepRestoringPolicies = (
  restore: () => FirewallPolicyRecovery,
  {
    initialDelayMs = 1_000,
    maxDelayMs = 60_000,
    onFailure = (_error: unknown, _retryInMs: number) => {
      // Callers that report failures pass their own handler.
    },
    schedule = (retry: () => void, delayMs: number) => {
      setTimeout(retry, delayMs);
    },
  } = {},
) => {
  let recovery = restore();
  const attempt = (delayMs: number) => {
    if (recovery.commands) return;
    onFailure(recovery.error, delayMs);
    schedule(() => {
      recovery = restore();
      attempt(Math.min(delayMs * 2, maxDelayMs));
    }, delayMs);
  };
  attempt(initialDelayMs);
  return () => recovery;
};

/**
 * Checks the host's policy routing against the committed policies every interval and restores it
 * when something else removed or changed it.
 */
export const keepRoutingInPlace = (
  current: () => FirewallPolicyRecovery,
  {
    intervalMs = 30_000,
    onRestored = () => {
      // Callers that report restores pass their own handler.
    },
    onFailure = (_error: unknown) => {
      // Callers that report failures pass their own handler.
    },
    schedule = (check: () => void, delayMs: number) => {
      setInterval(check, delayMs).unref();
    },
  } = {},
) => {
  schedule(() => {
    const { commands } = current();
    if (!commands) return;
    try {
      if (commands.checkRouting() === "restored") onRestored();
    } catch (error) {
      onFailure(error);
    }
  }, intervalMs);
};

/** How long a supported probe result stands before the routing check probes again. */
const SUPPORT_RECHECK_MS = 5 * 60_000;

export class FirewallPolicyCommands {
  private needsRecovery = false;
  private routingSupport: EgressRoutingSupport;
  private supportProbedAt: number;

  get recoveryPending() {
    return this.needsRecovery;
  }

  /** As of startup or the last probe; an unsupported host is probed at every routing check. */
  get egressRouting() {
    return this.routingSupport;
  }

  private constructor(
    private readonly adapter: FirewallAdapter,
    private readonly store: FirewallPolicyStore,
  ) {
    this.routingSupport = adapter.egressRoutingSupport();
    this.supportProbedAt = Date.now();
  }

  static restore(
    store: FirewallPolicyStore,
    selectAdapter: () => FirewallAdapter,
  ): FirewallPolicyRecovery {
    let adapter: FirewallAdapter | undefined;
    try {
      const { policies, egressRoutingInstalled } = store.load();
      adapter = selectAdapter();
      adapter.reconcile(policies, { routingInstalled: egressRoutingInstalled });
      return {
        commands: new FirewallPolicyCommands(adapter, store),
        adapterName: adapter.name,
      };
    } catch (error) {
      return { adapterName: adapter?.name, error };
    }
  }

  reconcile(desired: ReadonlyMap<string, FirewallPolicy>, startedAt: number) {
    const state = this.currentState();
    if (state.lastReconciledAt !== null && startedAt < state.lastReconciledAt) {
      return "stale";
    }

    const policies = new Map<string, FirewallPolicy>();
    for (const [id, policy] of desired) {
      const existing = state.policies.get(id);
      const newerRevisionForSameRuntime =
        existing?.containerId === policy.containerId &&
        (policy.revision ?? 0) > (existing.revision ?? 0);
      if (
        (policy.revision ?? 0) < (state.revisions.get(id) ?? 0) ||
        this.wasRemoved(state.removals, policy, startedAt) ||
        (!newerRevisionForSameRuntime &&
          existing &&
          existing.generation >= startedAt)
      ) {
        if (existing) policies.set(id, existing);
        continue;
      }
      policies.set(
        id,
        policy.generation === startedAt
          ? policy
          : { ...policy, generation: startedAt },
      );
    }
    for (const [id, policy] of state.policies) {
      if (
        policy.startup ||
        state.policies.get(`startup-${id}`)?.startup ||
        (!policies.has(id) && policy.generation >= startedAt)
      ) {
        policies.set(id, policy);
      }
    }
    state.lastReconciledAt = startedAt;
    // The durable snapshot timestamp blocks older replays after pruning removals.
    for (const [id, removedAt] of state.removals) {
      if (removedAt < startedAt) state.removals.delete(id);
    }

    // Policies kept from the current state must still agree with the desired ones.
    assertCompatibleEgress(policies.values());
    state.policies = policies;
    for (const { applicationId, revision } of policies.values()) {
      if (revision !== undefined) {
        state.revisions.set(
          applicationId,
          Math.max(state.revisions.get(applicationId) ?? 0, revision),
        );
      }
    }
    this.commit(state);
    return "applied";
  }

  /**
   * Restores the committed policies when the host's policy routing drifted from them. Routing the
   * agent never installed is not checked.
   */
  checkRouting(now = Date.now()) {
    if (
      !this.routingSupport.supported ||
      now - this.supportProbedAt >= SUPPORT_RECHECK_MS
    ) {
      this.routingSupport = this.adapter.egressRoutingSupport();
      this.supportProbedAt = now;
    }
    const { policies, egressRoutingInstalled } = this.currentState();
    if (!egressRoutingInstalled && !routedPolicies(policies.values()).length) {
      return "unchanged";
    }
    if (this.adapter.routingInPlace(policies)) return "unchanged";
    try {
      this.adapter.reconcile(policies);
    } catch (error) {
      if (error instanceof PartialFirewallUpdateError)
        this.needsRecovery = true;
      throw error;
    }
    return "restored";
  }

  apply(policy: FirewallPolicy) {
    return this.applyPolicy(this.currentState(), policy);
  }

  refresh(policy: FirewallPolicy) {
    const state = this.currentState();
    const existing = state.policies.get(policy.applicationId);
    if (
      !policy.enabled ||
      policy.startup ||
      policy.revision === undefined ||
      !existing?.enabled ||
      existing.startup ||
      existing.containerId !== policy.containerId ||
      (existing.revision ?? 0) !== policy.revision
    ) {
      return "stale";
    }
    return this.applyPolicy(state, policy);
  }

  remove(
    id: string,
    expectedContainerId?: string,
    generation?: number,
    revision?: number,
  ) {
    const state = this.currentState();
    const existing = state.policies.get(id);
    if (
      (revision ?? 0) < (state.revisions.get(id) ?? 0) ||
      (generation !== undefined &&
        ((existing &&
          (existing.revision ?? 0) === (revision ?? 0) &&
          existing.generation >= generation) ||
          (state.lastReconciledAt !== null &&
            state.lastReconciledAt > generation)))
    ) {
      return "unchanged";
    }
    if (
      expectedContainerId !== undefined &&
      existing &&
      existing.containerId !== expectedContainerId
    ) {
      return "unchanged";
    }

    const key =
      expectedContainerId === undefined
        ? id
        : containerRemovalKey(id, expectedContainerId);
    if (revision !== undefined) state.revisions.set(id, revision);
    state.removals.set(
      key,
      Math.max(
        generation ?? Date.now(),
        existing?.generation ?? 0,
        state.removals.get(key) ?? 0,
      ),
    );
    if (expectedContainerId !== undefined && !existing) {
      this.store.save(state);
      return "unchanged";
    }

    state.policies.delete(id);
    this.commit(state);
    return "applied";
  }

  private applyPolicy(state: FirewallPolicyState, policy: FirewallPolicy) {
    const id = policy.applicationId;
    const existing = state.policies.get(id);
    if (
      (policy.revision ?? 0) < (state.revisions.get(id) ?? 0) ||
      (existing &&
        (existing.revision ?? 0) === (policy.revision ?? 0) &&
        existing.generation > policy.generation) ||
      this.wasRemoved(state.removals, policy, policy.generation) ||
      (!existing &&
        state.lastReconciledAt !== null &&
        state.lastReconciledAt > policy.generation)
    ) {
      return "stale";
    }

    assertCompatibleEgress([
      ...[...state.policies.values()].filter(
        (held) => held.applicationId !== id,
      ),
      policy,
    ]);
    state.policies.set(id, policy);
    if (policy.revision !== undefined) state.revisions.set(id, policy.revision);
    state.removals.delete(id);
    state.removals.delete(containerRemovalKey(id, policy.containerId));
    this.commit(state);
    return "applied";
  }

  private currentState() {
    const state = this.store.snapshot();
    if (!this.needsRecovery) return state;
    try {
      this.adapter.reconcile(state.policies);
      this.needsRecovery = false;
      return this.store.snapshot();
    } catch (error) {
      throw new FirewallPolicyRecoveryPendingError(error);
    }
  }

  private commit(next: FirewallPolicyState) {
    const routingInstalled = next.egressRoutingInstalled;
    const routed = routedPolicies(next.policies.values()).length > 0;
    if (routed && !routingInstalled) {
      // Recorded before installing, so routing left by a crash part way is cleaned up at startup.
      this.store.save({
        ...this.store.snapshot(),
        egressRoutingInstalled: true,
      });
    }
    // Installing policies without routing removes any routing left on the host.
    next.egressRoutingInstalled = routed;
    let installed = false;
    try {
      this.store.save(next, () => {
        this.adapter.reconcile(next.policies, {
          routingInstalled: routingInstalled || routed,
        });
        installed = true;
      });
    } catch (error) {
      // A failure part way through installing is rolled back to the committed policies as well.
      if (installed || error instanceof PartialFirewallUpdateError) {
        try {
          this.adapter.reconcile(this.store.snapshot().policies);
        } catch (rollbackError) {
          this.needsRecovery = true;
          throw new AggregateError(
            [error, rollbackError],
            "Could not persist the firewall update or restore the previous rules.",
            { cause: rollbackError },
          );
        }
      }
      throw error;
    }
  }

  private wasRemoved(
    removals: Map<string, number>,
    policy: FirewallPolicy,
    generation: number,
  ) {
    const { applicationId, containerId } = policy;
    return (
      generation <=
      Math.max(
        removals.get(applicationId) ?? -1,
        removals.get(containerRemovalKey(applicationId, containerId)) ?? -1,
      )
    );
  }
}
