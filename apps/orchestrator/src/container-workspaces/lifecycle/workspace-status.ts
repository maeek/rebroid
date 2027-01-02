import { Injectable, Logger } from '@nestjs/common';
import type {
  WorkspaceProblem,
  WorkspacePull,
  WorkspaceState,
} from '@rebroid/core/contracts/container-workspaces';
import type { ManagedContainerListing } from '../../docker/contracts/managed-containers.port';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { WorkspaceClaimLostError } from '../persistence/container-workspaces.repository';
import { problemOf } from './workspace-errors';

/** `settling` finds out what became of a container and is not shown as a change. */
type WorkspaceOperationKind = 'starting' | 'stopping' | 'removing' | 'settling';

export interface WorkspaceOperation {
  readonly kind: WorkspaceOperationKind;
  readonly pull: WorkspacePull | null;
  /** Never rejects. False when the change failed. */
  readonly done: Promise<boolean>;
  abort(): void;
}

/**
 * What this process knows of the workspaces beside their rows: the change each
 * one is in, what the engine last showed, and why the last change failed.
 */
@Injectable()
export class WorkspaceStatus {
  private readonly logger = new Logger(WorkspaceStatus.name);
  private readonly operations = new Map<string, WorkspaceOperation>();
  private readonly problems = new Map<string, WorkspaceProblem>();
  /** When each workspace stops because nobody watches it, once that is near. */
  private readonly stops = new Map<string, Date>();
  /** The running containers by workspace. */
  private readonly running = new Map<
    string,
    { hostId: string; containerId: string }
  >();
  /** Those whose screen a workflow uses. */
  private readonly heldScreens = new Set<string>();
  /** The hosts that answered when they were asked last. */
  private readonly answering = new Set<string>();
  /** Counts the changes, so that a slow read of the engine does not undo a newer one. */
  private revision = 0;
  private readonly changedAt = new Map<string, number>();

  operation(id: string) {
    return this.operations.get(id);
  }

  /**
   * Begins a change, which takes the place of the one before it: that one is
   * aborted and has settled before `work` starts.
   */
  begin(
    id: string,
    kind: WorkspaceOperationKind,
    work: (signal: AbortSignal) => Promise<void>,
  ): WorkspaceOperation {
    const previous = this.operations.get(id);
    previous?.abort();
    if (kind !== 'settling') this.problems.delete(id);
    this.stops.delete(id);
    const controller = new AbortController();
    const run = async () => {
      await previous?.done;
      try {
        await work(controller.signal);
        return true;
      } catch (error) {
        this.failed(id, kind, error, controller.signal);
        return false;
      } finally {
        if (this.operations.get(id) === operation) this.operations.delete(id);
      }
    };
    const operation = {
      kind,
      pull: null,
      abort: () => controller.abort(),
      done: Promise.resolve(true),
    };
    this.operations.set(id, operation);
    operation.done = run();
    return operation;
  }

  setPull(id: string, pull: WorkspacePull | null) {
    const operation = this.operations.get(id);
    if (operation) Object.assign(operation, { pull });
  }

  problem(id: string) {
    return this.problems.get(id) ?? null;
  }

  setProblem(id: string, problem: WorkspaceProblem) {
    this.problems.set(id, problem);
  }

  /** Forgets the problem if it has the code. Returns whether it had. */
  clearProblem(id: string, code: string) {
    return this.problems.get(id)?.code === code && this.problems.delete(id);
  }

  stopsAt(id: string) {
    return this.stops.get(id) ?? null;
  }

  /** Returns whether that is news. */
  setStopsAt(id: string, at: Date | null) {
    if (!at) return this.stops.delete(id);
    if (this.stops.get(id)?.getTime() === at.getTime()) return false;
    this.stops.set(id, at);
    return true;
  }

  isUsedByWorkflow(id: string) {
    return this.heldScreens.has(id);
  }

  setUsedByWorkflow(id: string, used: boolean) {
    if (used) this.heldScreens.add(id);
    else this.heldScreens.delete(id);
  }

  forget(id: string) {
    this.heldScreens.delete(id);
    this.problems.delete(id);
    this.stops.delete(id);
    this.running.delete(id);
    this.changedAt.delete(id);
  }

  /** What a change left behind: the container that runs, or null for none. */
  setRunning(
    { id, hostId }: Pick<ContainerWorkspace, 'hostId' | 'id'>,
    containerId: string | null,
  ) {
    this.revision += 1;
    this.changedAt.set(id, this.revision);
    // The host has just done what the change asked.
    this.answering.add(hostId);
    if (containerId) this.running.set(id, { hostId, containerId });
    else this.running.delete(id);
  }

  /** Call it before a host is read, and pass the result to `observed`. */
  beginObservation() {
    return this.revision;
  }

  /** Null for a host that did not answer, which says nothing about its containers. */
  observed(
    hostId: string,
    since: number,
    containers: readonly ManagedContainerListing[] | null,
  ) {
    if (!containers) {
      this.answering.delete(hostId);
      return;
    }
    this.answering.add(hostId);
    const changedSince = (id: string) => (this.changedAt.get(id) ?? 0) > since;
    for (const [id, running] of this.running)
      if (running.hostId === hostId && !changedSince(id))
        this.running.delete(id);
    for (const { ownerId, containerId, running } of containers)
      if (running && !changedSince(ownerId))
        this.running.set(ownerId, { hostId, containerId });
  }

  /** The state to show. Only the container of the last start counts as running. */
  stateOf(row: ContainerWorkspace): WorkspaceState {
    const operation = this.operations.get(row.id);
    if (operation && operation.kind !== 'settling') return operation.kind;
    if (row.reservation) return 'unknown';
    if (row.desiredState === 'stopped') return 'stopped';
    if (!this.answering.has(row.hostId)) return 'unknown';
    return this.running.get(row.id)?.containerId === row.containerId
      ? 'running'
      : 'stopped';
  }

  private failed(
    id: string,
    kind: WorkspaceOperationKind,
    error: unknown,
    signal: AbortSignal,
  ) {
    // Whoever aborted it or took it over says what happens now.
    if (signal.aborted || error instanceof WorkspaceClaimLostError) return;
    const problem = problemOf(error);
    this.logger.warn(
      `Container workspace ${id} failed while ${kind}: ${problem.code}: ${problem.message}`,
    );
    if (kind !== 'settling') this.problems.set(id, problem);
  }
}
