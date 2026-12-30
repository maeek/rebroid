import type { HostReadStatus } from '../inventory/inventory-read-types';
import {
  LibvirtAdapterError,
  type MachineRef,
  type ConsoleSetupAppliesAt,
  type MachineSummary,
} from '@rebroid/libvirt-adapter/contracts';
import type { Caller } from '../scope/caller';

/** The power actions of a machine, named as in the action routes. */
export const machinePowerActions = [
  'start',
  'shutdown',
  'force-off',
  'reboot',
  'reset',
  'pause',
  'resume',
] as const;

export type MachinePowerAction = (typeof machinePowerActions)[number];

/**
 * Everything the lifecycle service does to a machine.
 * @public
 */
export type MachineAction =
  | MachinePowerAction
  | 'autostart'
  | 'create'
  | 'delete'
  | 'console-setup'
  | 'edit-definition'
  | MachineSnapshotAction
  | 'tune'
  | MachineStorageAction;

/** The changes of a machine's disks, named as in the activity log. */
export type MachineStorageAction =
  | 'disk-resize'
  | 'block-job'
  | 'checkpoint-create'
  | 'checkpoint-delete'
  | 'backup'
  | 'job-abort'
  | 'fs-freeze'
  | 'fs-thaw'
  | 'guest-tools-insert'
  | 'guest-tools-eject';

/** The snapshot changes of a machine, named as in the activity log. */
type MachineSnapshotAction =
  'snapshot-create' | 'snapshot-revert' | 'snapshot-delete';

/**
 * Who asked for an action: the calling user, or a scheduled task by its name.
 * @public
 */
export type MachineActor =
  | {
      kind: 'user';
      userId: string;
      /** The user's workflow run that did it. */
      workflow?: { name: string; runId: string };
    }
  | { kind: 'scheduled-task'; taskName: string };

/**
 * What an action runs with. `caller` decides which machines it may touch
 * (an out-of-scope machine is not found); `actor` is who is reported as having
 * done it, which is the calling user unless a scheduled task runs the action
 * with scope `all`.
 */
export interface MachineActionContext {
  caller: Caller;
  actor: MachineActor;
  /**
   * The owner's open-machine limit from the quota header, for a start or a
   * resume from shut off. Without it nothing is counted.
   */
  maxOpenMachines?: number;
  /** Stops waiting for the action; libvirt still finishes a call it has accepted. */
  signal?: AbortSignal;
  /**
   * Asked when the action's turn comes, right before it runs. It throws when
   * the action may no longer run, and then nothing was changed or recorded. It
   * may set `maxOpenMachines` to the limit of that moment.
   */
  assertStillAllowed?: () => Promise<void>;
  /**
   * Called when a snapshot is about to be taken or reverted to, after the reads
   * that come first. What it throws keeps the change from being sent.
   */
  beforeSnapshotChange?: () => void;
}

/** A user acting for themselves: the caller is the actor. */
export const userContext = (
  caller: Caller,
  maxOpenMachines?: number,
): MachineActionContext => ({
  caller,
  actor: { kind: 'user', userId: caller.userId },
  maxOpenMachines,
});

/** The fresh state of the machine after the action, with its host's freshness. */
export interface MachineActionResult {
  host: HostReadStatus;
  machine: MachineSummary;
}

/**
 * The host carried out a change, but the machine could not be read after it.
 * It has no reason, because one such as `host_busy` belongs to the read and
 * would say that the change never ran. So would `HostUnavailable`.
 */
export class MachineUnreadError extends LibvirtAdapterError {
  constructor(cause: LibvirtAdapterError) {
    super(cause.kind === 'HostUnavailable' ? 'ConnectionLost' : cause.kind);
    this.cause = cause;
  }
}

/** One action in flight, as the activity journal sees it. */
export interface MachineActionRecord {
  ref: MachineRef;
  action: MachineAction;
  actor: MachineActor;
  /** For `autostart`: the value being set. */
  enabled?: boolean;
}

export interface MachineActionHandle {
  /** Called once, after libvirt answered or the action failed first. */
  finish(
    outcome:
      | {
          ok: true;
          /** For `console-setup`, `edit-definition` and guest tools: when the change takes effect. */
          appliesAt?: ConsoleSetupAppliesAt;
        }
      | { ok: false; error: unknown },
  ): void;
}

/**
 * Hears about every action around its libvirt call. `MachineActivityRecorder`
 * binds here and reports the action to the audit log.
 */
export interface MachineActionJournal {
  /** Called inside the machine's queue, right before the libvirt call. */
  begin(record: MachineActionRecord): MachineActionHandle;
}

export const MACHINE_ACTION_JOURNAL = Symbol('MACHINE_ACTION_JOURNAL');

/** The journal until a recorder is bound. */
export const noMachineActionJournal: MachineActionJournal = {
  begin: () => ({ finish: () => undefined }),
};
