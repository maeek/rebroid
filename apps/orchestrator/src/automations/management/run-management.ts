import type {
  ManagedKind,
  ManagedRef,
  ManagementAction,
} from '@rebroid/core/automation/management/action';
import type { RunOrigin } from '@rebroid/core/automation/management/act-contract';
import { isSameRef } from '@rebroid/core/automation/management/ref';
import { isRecord } from '../../common/object-record';

/** What a run stores about something that one of its steps created. */
export interface StoredCreated {
  stepId: string;
  kind: ManagedKind;
  ref: ManagedRef;
  /** Somebody decided that it stays. */
  keep?: true;
  deleted?: true;
}

/** The same while the run goes on, with what its step answered. */
export interface CreatedThing extends StoredCreated {
  action: ManagementAction;
  outputs: Record<string, unknown>;
  /** Steps at the end of the run that may have changed it already. */
  uncertainSteps: Set<string>;
}

/** The machine of a run, for the steps that end or replace it. */
export interface HeldMachine {
  /** Reads what is known about the machine once more, before a step ends it. */
  remember(): void;
  /** The run no longer has its machine. Later steps that need it name this step. */
  giveUp(endedBy: string): void;
  /** Takes the machine again, as it is after the step. Throws when that fails, and the run then is without it. */
  holdAgain(after: string, signal: AbortSignal): Promise<void>;
}

const nameOf = ({ ref, outputs }: CreatedThing) => {
  if (ref.label) return ref.label;
  if (typeof outputs.name === 'string' && outputs.name) return outputs.name;
  if ('name' in ref) return ref.name;
  return 'uuid' in ref ? ref.uuid : ref.id;
};

/** Why a run cannot have a machine that a run above it holds. */
export const usedByStarter =
  'The workflow that started this run is using that machine.';

interface ManagedRun {
  runId: string;
  origin: RunOrigin;
  workflow: { id: string; name: string };
  held: HeldMachine;
  /** Throws once the webhook that started the run may no longer do so. */
  assertGrant?: () => Promise<void>;
  /** The step of another run that started this one. */
  parent?: { management: RunManagement; stepId: string };
  /** Set for a run on one machine of a block. */
  block?: {
    /** Steps that may have been done to the same thing in the run on an earlier machine. */
    uncertain: Set<string>;
    /** The author of the workflow saw which machine this is, and not only who started it. */
    isMachineSeen: boolean;
  };
}

/** What one run knows about its management steps. It lives as long as the run, or the run that started it. */
export class RunManagement {
  readonly created: CreatedThing[] = [];
  /** Steps that may have been done without an answer. None of them runs a second time. */
  readonly uncertain: Set<string>;
  /** Loops over a list that is written in the workflow, whose entries its author saw. */
  readonly writtenLoops: Set<string>;
  readonly runId: string;
  readonly origin: RunOrigin;
  readonly workflow: ManagedRun['workflow'];
  readonly held: HeldMachine;
  readonly assertGrant: () => Promise<void>;
  readonly isMachineSeen: boolean;
  /** The runs that created something, among all that the first one led to. */
  private readonly creators: RunManagement[];
  private readonly parent: ManagedRun['parent'];
  private readonly block: ManagedRun['block'];
  private readonly pending = new Set<Promise<unknown>>();
  private requests = new AbortController();

  constructor(run: ManagedRun) {
    const { parent, block } = run;
    this.runId = run.runId;
    this.origin = run.origin;
    this.workflow = run.workflow;
    this.held = run.held;
    this.assertGrant = run.assertGrant ?? (async () => {});
    this.parent = parent;
    this.block = block;
    this.isMachineSeen = block?.isMachineSeen ?? true;
    this.creators = parent?.management.creators ?? [];
    this.uncertain = new Set(block?.uncertain);
    this.writtenLoops = new Set(block && parent?.management.writtenLoops);
  }

  /** The first of the runs that led to this one. */
  get rootRunId(): string {
    return this.parent?.management.rootRunId ?? this.runId;
  }

  /** Names of what the run and those it started created and did not delete, for the steps at its end. */
  get leftBehind() {
    return this.creators
      .filter((run) => run.isWithin(this.runId))
      .flatMap(({ created }) => created)
      .filter(({ deleted, keep }) => !deleted && !keep)
      .map(nameOf);
  }

  /** Whether this is the run, or one that it led to. */
  isWithin(runId: string): boolean {
    return (
      this.runId === runId || (this.parent?.management.isWithin(runId) ?? false)
    );
  }

  isCreatedHere(kind: ManagedKind, ref: ManagedRef) {
    return this.creators.some(({ created }) =>
      created.some(
        (thing) => thing.kind === kind && isSameRef(kind, thing.ref, ref),
      ),
    );
  }

  addCreated(thing: CreatedThing) {
    if (this.created.length === 0) this.creators.push(this);
    this.created.push(thing);
  }

  /** Marks what a step deleted, and returns the runs that created it. */
  markDeleted(isDeleted: (thing: CreatedThing) => boolean) {
    return this.creators.filter(({ created }) => {
      const deleted = created.filter(
        (thing) => !thing.deleted && isDeleted(thing),
      );
      for (const thing of deleted) thing.deleted = true;
      return deleted.length > 0;
    });
  }

  /** Keeps a step from running again, and with it the step that started this run. */
  markUncertain(stepId: string, { isOnOwnMachine = false } = {}) {
    this.uncertain.add(stepId);
    if (!isOnOwnMachine) this.block?.uncertain.add(stepId);
    this.parent?.management.markUncertain(this.parent.stepId);
  }

  /** What the run stores, with a name for people in place of what its steps answered. */
  stored(): StoredCreated[] {
    return this.created.map((thing) => {
      const { stepId, kind, ref, keep, deleted } = thing;
      return {
        stepId,
        kind,
        ref: { ...ref, label: nameOf(thing).slice(0, 200) },
        ...(keep && { keep }),
        ...(deleted && { deleted }),
      };
    });
  }

  /**
   * Follows a change to its end, also when its step no longer waits for it: what
   * it created has to be known before the run cleans up. The signal ends the
   * request when `settle` gives up.
   */
  follow<T>(change: (signal: AbortSignal) => Promise<T>) {
    const work = change(this.requests.signal);
    this.awaitEnd(work);
    return work;
  }

  /** Has the end of the run wait for this too. */
  awaitEnd(work: Promise<unknown>) {
    const settled = work.then(
      () => undefined,
      () => undefined,
    );
    this.pending.add(settled);
    void settled.then(() => this.pending.delete(settled));
  }

  /** Waits for the changes that no step waits for any more, then ends their requests. */
  async settle(limitMs: number, stop: AbortSignal) {
    if (this.pending.size === 0) return;
    const { requests } = this;
    const giveUp = () => requests.abort(new Error('The run ends.'));
    const timer = setTimeout(giveUp, limitMs);
    stop.addEventListener('abort', giveUp, { once: true });
    if (stop.aborted) giveUp();
    await Promise.all(this.pending);
    clearTimeout(timer);
    stop.removeEventListener('abort', giveUp);
    if (requests.signal.aborted) this.requests = new AbortController();
  }
}

/** The list in `createdJson`. Empty for a run that created nothing. */
export const readStoredCreated = (
  json: string | null | undefined,
): StoredCreated[] => {
  if (!json) return [];
  const list: unknown = JSON.parse(json);
  return Array.isArray(list) ? (list.filter(isRecord) as never) : [];
};
