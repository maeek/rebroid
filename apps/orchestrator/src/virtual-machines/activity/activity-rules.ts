import type {
  ConsoleSetupAppliesAt,
  InventoryChange,
} from '@rebroid/libvirt-adapter/contracts';
import type { MachineAction, MachineActor } from '../lifecycle/machine-actions';

/** How long after an action ends a libvirt event still counts as its own. */
const ownEventWindowMs = 10_000;

/**
 * A shutdown is accepted at once but the guest stops when it is ready, so its
 * `stopped` event may come long after the call returned.
 */
const shutdownEventWindowMs = 5 * 60_000;

/** The machine changes the activity log tells apart from `config`. */
export type MachineTransition = Extract<
  InventoryChange,
  { uuid: string }
>['change'];

export type ReportedTransition = Exclude<MachineTransition, 'config'>;

/** Power and definition changes of a machine; `config` is never reported. */
export const isReportedTransition = (
  change: MachineTransition,
): change is ReportedTransition => change !== 'config';

/**
 * The events an action makes libvirt send, from the adapter's event mapping and
 * what the QEMU driver does: a start sends `started` and then `resumed` (the
 * vCPUs begin running); reboot, reset and autostart send no lifecycle event.
 */
const producedBy: Readonly<
  Record<MachineAction, readonly ReportedTransition[]>
> = {
  start: ['started', 'resumed'],
  shutdown: ['stopped'],
  'force-off': ['stopped'],
  reboot: [],
  reset: [],
  pause: ['paused'],
  resume: ['resumed'],
  autostart: [],
  create: ['defined'],
  // Deleting a running machine turns it off first.
  delete: ['stopped', 'undefined'],
  // libvirt reports a definition that updates a machine as `config`, which is never reported.
  'console-setup': [],
  'edit-definition': [],
  'snapshot-create': [],
  // Reverting returns the machine to the snapshot's state, which may start, stop or pause it.
  'snapshot-revert': ['started', 'resumed', 'stopped', 'paused'],
  'snapshot-delete': [],
  tune: [],
  'disk-resize': [],
  'block-job': [],
  'checkpoint-create': [],
  'checkpoint-delete': [],
  // A backup or another domain job pauses nothing on its own.
  backup: [],
  'job-abort': [],
  'fs-freeze': [],
  'fs-thaw': [],
  'guest-tools-insert': [],
  'guest-tools-eject': [],
};

export const eventsProducedBy = (action: MachineAction) => producedBy[action];

/** How long an action's events keep counting as its own once it has ended. */
export const eventWindowMs = (action: MachineAction) =>
  action === 'shutdown' ? shutdownEventWindowMs : ownEventWindowMs;

/** The audit action of an action Rebroid ran, or of the same change seen outside. */
export type ActivityAction =
  MachineAction | 'stop' | 'define' | 'undefine' | 'console-opened';

/** What an outside change is called: it may be any way of stopping, so it is `stop`. */
const outsideActions: Readonly<Record<ReportedTransition, ActivityAction>> = {
  started: 'start',
  stopped: 'stop',
  paused: 'pause',
  resumed: 'resume',
  defined: 'define',
  undefined: 'undefine',
};

export const outsideActionOf = (change: ReportedTransition): ActivityAction =>
  outsideActions[change];

/** Who did it, as the web app's audit log takes it. */
export type ActivityActor =
  | { kind: 'user'; userId: string }
  | { kind: 'scheduled_task'; name: string }
  | { kind: 'outside' };

export const activityActorOf = (actor: MachineActor): ActivityActor =>
  actor.kind === 'user'
    ? { kind: 'user', userId: actor.userId }
    : { kind: 'scheduled_task', name: actor.taskName };

export const workflowOf = (actor: MachineActor) =>
  actor.kind === 'user' ? actor.workflow : undefined;

/** One entry of the audit log, as the outbox holds it and the web endpoint takes it. */
export interface ActivityReport {
  /** Stable per entry, so the web app can recognize a retried delivery. */
  reportId: string;
  occurredAt: string;
  action: ActivityAction;
  actor: ActivityActor;
  outcome: 'success' | 'failure';
  /** For a failure: the libvirt error kind or conflict code, never a message. */
  failure?: string;
  machine: {
    hostId: string;
    hostName: string;
    uuid: string;
    name: string;
    /** What Rebroid calls the machine, when its record has a name. */
    displayName?: string;
    /** The machine's icon key, when its record has one. */
    icon?: string;
  };
  /** For `autostart`: the value that was set. */
  enabled?: boolean;
  /** For `console-setup` and `edit-definition`: when the change takes effect. */
  appliesAt?: ConsoleSetupAppliesAt;
  /** The workflow run that did it for the user. */
  workflow?: { name: string; runId: string };
  /** For `console-opened`: what the console allows the viewer to do. */
  console?: { control: boolean; clipboard: boolean };
}
