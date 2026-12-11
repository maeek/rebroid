import type { FirewallPolicy } from "@rebroid/core/firewall/policy";
import type { FirewallAdapter } from "./firewall";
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

export class FirewallPolicyCommands {
  private needsRecovery = false;

  get recoveryPending() {
    return this.needsRecovery;
  }

  private constructor(
    private readonly adapter: FirewallAdapter,
    private readonly store: FirewallPolicyStore,
  ) {}

  static restore(
    store: FirewallPolicyStore,
    selectAdapter: () => FirewallAdapter,
  ): FirewallPolicyRecovery {
    let adapter: FirewallAdapter | undefined;
    try {
      const { policies } = store.load();
      adapter = selectAdapter();
      adapter.reconcile(policies);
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
    let installed = false;
    try {
      this.store.save(next, () => {
        this.adapter.reconcile(next.policies);
        installed = true;
      });
    } catch (error) {
      if (installed) {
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
