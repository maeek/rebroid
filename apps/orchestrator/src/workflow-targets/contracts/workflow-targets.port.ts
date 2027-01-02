import type { EntityManager } from 'typeorm';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import type { FeatureFlagKey } from '../../feature-flags/feature-flag.registry';
import type {
  TargetCapability,
  WorkflowTargetOffer,
} from '@rebroid/core/automation/target-capabilities';
import type {
  MachinePowerPort,
  MachineResetPort,
  MachineSnapshotPort,
  MachineStatePort,
} from './machine-ports';
import type {
  ClipboardPort,
  DesktopInputPort,
  PointerPort,
  ScreenPort,
  TextPort,
} from './screen-ports';

export const WORKFLOW_TARGETS = Symbol('WORKFLOW_TARGETS');

/** An Android device, with what a run may choose for it. */
export interface DeviceTarget {
  kind: 'device';
  id: string;
  /** The run was admitted on an external device. */
  external?: boolean;
  /** The verified attachment of an external device. */
  attachmentId?: string | null;
  profileMode?: string | null;
  profileName?: string | null;
  /** Uses the profile the device has now, whatever it is. */
  currentProfileOnly?: boolean;
  startIfNeeded?: boolean;
}

/** A virtual machine on a libvirt host. A run never starts it by itself: a step does. */
export interface VirtualMachineTarget {
  kind: 'virtual-machine';
  hostId: string;
  /** In lower case. */
  uuid: string;
}

/** A container workspace by its id. A run never starts it by itself: a step does. */
export interface ContainerWorkspaceTarget {
  kind: 'container-workspace';
  /** In lower case. */
  id: string;
}

/** A Docker container by its name. A run is bound to the id it had when the run was queued. */
export interface ContainerTarget {
  kind: 'container';
  name: string;
  /** The Docker host behind an agent. Without one it is Rebroid's own. */
  hostId?: string;
  id?: string;
}

/** No machine: the steps of the run only ask web for changes, or decide and wait. */
export interface NoMachineTarget {
  kind: 'none';
  /** The workflow, of which one such run goes at a time. */
  id: string;
}

/** What one run works on. Each kind keeps its own options in its branch. */
export type WorkflowTarget =
  | DeviceTarget
  | VirtualMachineTarget
  | ContainerWorkspaceTarget
  | ContainerTarget
  | NoMachineTarget;

/**
 * What commands can use on a target. A port that only one kind has is added in
 * the contract file of that kind, by declaration merging.
 */
export interface TargetAdapters {
  power?: MachinePowerPort;
  reset?: MachineResetPort;
  state?: MachineStatePort;
  snapshots?: MachineSnapshotPort;
  screen?: ScreenPort;
  pointer?: PointerPort;
  text?: TextPort;
  desktopInput?: DesktopInputPort;
  clipboard?: ClipboardPort;
}

/** What the account may do on the target, from the last authorization. */
export interface TargetGrant {
  canUseInternet: boolean;
  defaultAiCapabilities?: string[];
}

export interface TargetAuthorizationRequest {
  operation: 'attach' | 'start' | 'connect';
  /** The command about to touch the target. */
  command?: string;
  attachmentId?: string;
  profileMode?: string | null;
  profileName?: string | null;
}

/** Authorizes the run. The engine makes it, because it knows who or what asked for the run. */
export interface TargetAuthorization {
  /**
   * Throws unless the account may still run this definition on this target.
   * Only `start` and `connect` return limits, and only a start
   * returns the groups of the account, which decide its templates and where it
   * may run.
   */
  authorize(
    request: TargetAuthorizationRequest,
    signal?: AbortSignal,
  ): Promise<
    TargetGrant & {
      maxOpenApps?: number;
      maxSessionSeconds?: number;
      groupIds?: string[];
    }
  >;
  /** Throws once the webhook that asked for the run may no longer do so. */
  assertWebhookGrant(): Promise<void>;
  /** An API token or a webhook asked for the run. It can be revoked while the run waits. */
  revocable: boolean;
}

export interface TargetPreparationPhase {
  phase: string;
  /** Shown in the run's events. */
  message: string;
  data?: Record<string, unknown>;
}

export interface AdmitTarget<Target extends WorkflowTarget = WorkflowTarget> {
  target: Target;
  ownerUserId: string;
  definition: AutomationDefinition;
  /** What each command of the definition uses of its target. */
  needsOf: (uses: string) => readonly TargetCapability[];
  /** A schedule asks. It is told what is wrong instead of queueing a run that cannot reach its target. */
  unattended?: boolean;
}

/** A target as its owner sees it, before anything asks for a run on it. */
export interface FoundTarget {
  offer: WorkflowTargetOffer;
  /** A feature that this target needs besides the one of its kind. */
  feature?: FeatureFlagKey;
  /** Set by a machine that a run reaches over a verified connection. The run is bound to that one. */
  attachment?: {
    /** Null while the machine is offline. */
    id: string | null;
    /** A run may connect the machine itself. */
    connectsForRuns: boolean;
  };
  /** Why this target cannot take such a run, although others of its kind can. */
  refusalOf?: (
    request: Pick<AdmitTarget, 'target' | 'definition' | 'needsOf'>,
  ) => string | undefined;
}

/** What a queued run stores about its target, besides the id. */
export interface AdmittedTarget {
  targetKind?:
    | 'external'
    | 'virtual-machine'
    | 'container-workspace'
    | 'container'
    | 'none';
  /** What admission verified: the attachment of an external device, or the id of a container. */
  targetAttachmentId?: string;
  targetHostId?: string;
}

export interface PrepareTarget<
  Target extends WorkflowTarget = WorkflowTarget,
> extends Omit<AdmitTarget<Target>, 'unattended'> {
  /** The run being prepared, for logs and for what the target records about the work. */
  runId: string;
  workflowName: string;
  authorization: TargetAuthorization;
  signal: AbortSignal;
  /** Runs work that a cancellation has to wait for. */
  admitWork: <T>(operation: () => Promise<T>) => Promise<T>;
  onPhase?: (phase: TargetPreparationPhase) => Promise<void>;
}

/** What a started run stores about the target it is bound to. */
export interface TargetBinding {
  targetProfileMode: string | null;
  targetProfileName: string | null;
  /** The attachment that preparation made. */
  targetAttachmentId?: string;
}

/** One target, held by one run. */
export interface PreparedTarget {
  readonly grant: TargetGrant;
  readonly binding: TargetBinding;
  /** Names this run of the machine, so that a shortcut can tell later whether it is still the same one. */
  readonly runtimeKey?: string;
  /** Values for conditions and bound fields, by the first part of their key. */
  conditionValues: () => Record<string, unknown>;
  /** The ports on the target as it was last seen. Work on the target goes through `use`. */
  adapters: (grant: TargetGrant) => TargetAdapters;
  /** Whether a command that does no work on the target still runs inside `use`, to notice a lost target. */
  holdsDuring?: (command: string) => boolean;
  /** Authorizes the run also before steps without a command, such as a condition. */
  readonly authorizesEveryStep?: boolean;
  /** Authorizes the run again. The engine calls it before each command that touches the target. */
  reauthorize?: (signal?: AbortSignal, command?: string) => Promise<void>;
  /** Checks that the target is still the one that was prepared, then runs the operation on it. */
  use: <T>(
    grant: TargetGrant,
    signal: AbortSignal | undefined,
    operation: (adapters: TargetAdapters) => Promise<T>,
  ) => Promise<T>;
  /** Checks after the last step that the run still has its target. */
  confirm?: (signal: AbortSignal) => Promise<void>;
  /**
   * Gives back what preparation took for this run. After a cancellation it can
   * run when the next run already has the target, so it may touch only that.
   */
  release?: () => Promise<void>;
}

/** How workflows find, hold and operate one kind of target. */
export interface WorkflowTargetProvider<
  Target extends WorkflowTarget = WorkflowTarget,
> {
  readonly kind: Target['kind'];
  /** Checked before a run is queued, unless the kind authorizes first. The provider checks it again before it works on a target. */
  readonly feature: FeatureFlagKey;
  /** Why a schedule was skipped while the feature is off. */
  readonly featureOffMessage: string;
  /** Why a run is refused while another one has the target. A device is named by its id instead. */
  readonly busyMessage?: string;
  /**
   * Set by a kind whose targets may not even be looked up for everybody: the
   * account is authorized before `admit`, and gets this text when it is refused.
   * `admit` then checks the feature as well.
   */
  readonly authorizeBeforeAdmission?: { refused: string };
  /** Throws when the owner's run cannot have this target, before the run is stored. */
  admit(request: AdmitTarget<Target>): Promise<AdmittedTarget>;
  prepare(request: PrepareTarget<Target>): Promise<PreparedTarget>;
  /**
   * Looks a target up outside a run, such as for its run history. Throws not
   * found unless the account owns it. A kind without owners leaves this out.
   */
  find?(target: Target, ownerUserId: string): Promise<FoundTarget>;
  /** Reads the attachment to bind a run to, in the transaction that stores the run. */
  readAttachment?(
    transaction: EntityManager,
    targetId: string,
    ownerUserId: string,
  ): Promise<string | null>;
  /** Throws unless the machine still is in the run that a finished workflow stored as `runtimeKey`. */
  assertSameRuntime?(
    target: Target,
    ownerUserId: string,
    runtimeKey: string,
  ): Promise<void>;
}

/**
 * Each kind registers its provider from a constructor in its own folder, so all
 * of them are known before a run is queued.
 */
export interface WorkflowTargetsPort {
  /** Throws on a kind that is already registered. */
  register(provider: WorkflowTargetProvider): void;
  /** Throws a conflict for a kind that no module registered. */
  providerOf(kind: WorkflowTarget['kind']): WorkflowTargetProvider;
}
