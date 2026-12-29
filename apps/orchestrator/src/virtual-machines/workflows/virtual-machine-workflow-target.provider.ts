import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  visitAutomationSteps,
  type AutomationDefinition,
} from '@rebroid/core/automation/definition';
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities';
import {
  machineUnavailable,
  virtualMachineNotFound,
} from '@rebroid/core/automation/schedule-skips';
import {
  LIBVIRT_CONSOLE,
  LIBVIRT_MACHINE_INSIGHTS,
  LibvirtAdapterError,
  type LibvirtConsolePort,
  type LibvirtMachineInsightsPort,
  type MachineRef,
  type MachineState,
} from '@rebroid/libvirt-adapter/contracts';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import {
  OWNER_OPEN_DEVICE_LIMIT,
  type OwnerOpenDeviceLimitPort,
} from '../../open-machine-ledger/contracts/owner-open-device-limit.port';
import {
  type MachinePowerPort,
  type MachineReading,
  type MachineSnapshotPort,
  requireAwaitedState,
  TargetOperationError,
} from '../../workflow-targets/contracts/machine-ports';
import {
  WORKFLOW_TARGETS,
  type AdmitTarget,
  type AdmittedTarget,
  type FoundTarget,
  type PreparedTarget,
  type PrepareTarget,
  type TargetAdapters,
  type VirtualMachineTarget,
  type WorkflowTargetProvider,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { ConsoleAutomationState } from '../console/automation/console-automation-state';
import { consoleProblemOf } from '../console/console-problem';
import {
  VM_CONSOLE_AUTOMATION,
  type VmConsoleAutomationPort,
} from '../contracts/vm-console-automation.port';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import {
  type MachineActionContext,
  type MachineActor,
  type MachinePowerAction,
  MachineUnreadError,
} from '../lifecycle/machine-actions';
import { startLimitOf } from '../lifecycle/start-limit';
import {
  lowerCased,
  VirtualMachineLifecycleService,
} from '../lifecycle/virtual-machine-lifecycle.service';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import { MachineSnapshotsService } from '../snapshots/machine-snapshots.service';
import { machineOperationFailure } from './machine-operation-failure';
import { isOff, isRunning, waitForMachineState } from './machine-state-wait';
import { RunConsole } from './run-console';

/** What the web app's audit log takes of a name. */
const maxReportedNameLength = 200;

/** One run's hold on a machine: who it acts for and as what it is reported. */
interface HeldMachine {
  ref: MachineRef;
  ownerUserId: string;
  actor: MachineActor;
  /** Last seen without a stored definition, so it is gone from its host once it is off. */
  transient: boolean;
  console: RunConsole;
}

/** When a change ends the console a run has. A restart keeps it: the machine stays on. */
const consoleEndOf: Partial<Record<MachinePowerAction, 'now' | 'later'>> = {
  start: 'now',
  'force-off': 'now',
  shutdown: 'later',
};

/** What a step does on the console of a machine. */
const consoleCapabilities: readonly TargetCapability[] = [
  'screen',
  'pointer',
  'text',
  'desktop-input',
  'clipboard',
];

const readingOf = (state: MachineState): MachineReading['state'] => {
  if (isRunning(state)) return 'running';
  if (isOff(state)) return 'shut-off';
  return state === 'paused' ? 'paused' : 'other';
};

/** Says that the snapshot may be what is missing. */
const snapshotMissing =
  (subject: string) =>
  (error: unknown): never => {
    if (
      error instanceof LibvirtAdapterError &&
      !(error instanceof MachineUnreadError) &&
      error.kind === 'NotFound'
    )
      throw new TargetOperationError(
        `${subject} failed: the virtual machine or the snapshot was not found on its host.`,
        'not_found',
        { cause: error },
      );
    throw error;
  };

const machineNotFound = () => new NotFoundException(virtualMachineNotFound);

/** Whether any step of the workflow, in any branch, needs the console. */
const usesConsole = (
  { spec }: AutomationDefinition,
  needsOf: (uses: string) => readonly TargetCapability[],
) => {
  let isUsed = false;
  visitAutomationSteps(spec.steps, (step) => {
    if ('uses' in step)
      isUsed ||= needsOf(step.uses).some((need) =>
        consoleCapabilities.includes(need),
      );
  });
  return isUsed;
};

/** A start whose turn came when the machine already ran. */
class AlreadyRunningError extends Error {}

/** A pause whose turn came when the machine was already paused. */
class AlreadyPausedError extends Error {}

/**
 * Waits for a change. A signal that aborts before the change was sent ends the
 * wait, because the change then refuses itself at its turn.
 */
const untilDone = async (
  change: Promise<unknown>,
  isSent: () => boolean,
  signal: AbortSignal,
) => {
  let cancel = () => {};
  const canceled = new Promise<never>((_, reject) => {
    cancel = () => {
      if (!isSent()) reject(signal.reason as Error);
    };
  });
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await Promise.race([change, canceled]);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
};

/**
 * Runs workflows on virtual machines. A run acts for the machine's owner and
 * for nobody else, so an administrator's workflow cannot use the machine of
 * another account or one without an owner.
 */
@Injectable()
export class VirtualMachineWorkflowTargetProvider implements WorkflowTargetProvider<VirtualMachineTarget> {
  readonly kind = 'virtual-machine';
  readonly noun = 'a virtual machine';
  readonly feature = VIRTUAL_MACHINES_FEATURE;
  readonly featureOffMessage = machineUnavailable.virtualMachinesOff;
  readonly busyMessage = machineUnavailable.virtualMachineBusy;

  constructor(
    @Inject(WORKFLOW_TARGETS) registry: WorkflowTargetsPort,
    private readonly model: InventoryReadModel,
    private readonly lifecycle: VirtualMachineLifecycleService,
    @Inject(LIBVIRT_MACHINE_INSIGHTS)
    private readonly insights: LibvirtMachineInsightsPort,
    @Inject(OWNER_OPEN_DEVICE_LIMIT)
    private readonly limits: OwnerOpenDeviceLimitPort,
    private readonly features: FeatureFlagsService,
    private readonly snapshots: MachineSnapshotsService,
    @Inject(LIBVIRT_CONSOLE) private readonly consoles: LibvirtConsolePort,
    @Inject(VM_CONSOLE_AUTOMATION)
    private readonly automation: VmConsoleAutomationPort,
    private readonly consoleState: ConsoleAutomationState,
    private readonly metadata: MachineMetadataService,
  ) {
    registry.register(this);
  }

  async find(
    target: VirtualMachineTarget,
    ownerUserId: string,
  ): Promise<FoundTarget> {
    const ref = lowerCased(target);
    this.assertUsable({ ref, ownerUserId, transient: false });
    return { offer: this.kind };
  }

  async admit({
    target,
    ownerUserId,
    unattended = false,
  }: AdmitTarget<VirtualMachineTarget>): Promise<AdmittedTarget> {
    const machine = { ref: lowerCased(target), ownerUserId, transient: false };
    if (unattended) this.assertReachable(machine);
    else {
      this.assertUsable(machine);
      if (!this.hostOf(machine.ref)) throw machineNotFound();
    }
    return { targetKind: this.kind, targetHostId: target.hostId };
  }

  async prepare({
    target,
    ownerUserId,
    definition,
    needsOf,
    runId,
    workflowName,
    authorization,
    signal,
    onPhase,
  }: PrepareTarget<VirtualMachineTarget>): Promise<PreparedTarget> {
    const ref = lowerCased(target);
    const machine: HeldMachine = {
      ref,
      ownerUserId,
      actor: {
        kind: 'user',
        userId: ownerUserId,
        workflow: { name: workflowName.slice(0, maxReportedNameLength), runId },
      },
      transient: false,
      console: new RunConsole({
        ref,
        consoles: this.automation,
        blockViewers: () => this.consoleState.blockForRun(ref),
        layoutOf: () => this.metadata.keyboardLayoutOf(ref),
        isPaused: () => this.summaryOf(ref)?.state === 'paused',
      }),
    };
    signal.throwIfAborted();
    this.assertUsable(machine);
    await onPhase?.({
      phase: 'checking-virtual-machine',
      message: 'Checking the virtual machine.',
    });
    const authorize = (during?: AbortSignal, command?: string) =>
      authorization.authorize(
        { operation: 'attach', ...(command && { command }) },
        during,
      );
    const { canUseInternet, defaultAiCapabilities } = await authorize(signal);
    await authorization.assertWebhookGrant();
    if (usesConsole(definition, needsOf))
      await this.assertConsoleSetUp(ref, signal);
    signal.throwIfAborted();
    this.assertUsable(machine);

    const adapters = this.adaptersFor(machine);
    return {
      grant: { canUseInternet, defaultAiCapabilities },
      binding: { targetProfileMode: null, targetProfileName: null },
      conditionValues: () => {
        // The name is the owner's, who may be somebody else by now.
        this.assertUsable(machine);
        return {
          targetDeviceId: ref.uuid,
          target: { id: ref.uuid, name: this.nameOf(ref), kind: this.kind },
        };
      },
      adapters: () => adapters,
      reauthorize: async (during, command) => {
        await authorize(during, command);
      },
      // A run that only waits would else keep a machine its account has lost.
      holdsDuring: () => true,
      use: async (_grant, during, operation) => {
        during?.throwIfAborted();
        this.assertUsable(machine);
        return operation(adapters);
      },
      confirm: async (during) => {
        await authorize(during);
        during.throwIfAborted();
        this.assertUsable(machine);
      },
      release: () => machine.console.release(),
    };
  }

  /**
   * Setting the console up takes a shutdown and a start, so a run that needs
   * it is refused before its first step. What only a running machine can tell
   * is left to the step.
   */
  private async assertConsoleSetUp(ref: MachineRef, signal: AbortSignal) {
    const info = await this.consoles
      .getConsoleInfo(ref, signal)
      .catch(() => undefined);
    signal.throwIfAborted();
    if (info?.vnc.state === 'setup-required')
      throw new TargetOperationError(
        consoleProblemOf(info.vnc) ?? '',
        'unsupported',
      );
  }

  private adaptersFor(machine: HeldMachine): TargetAdapters {
    const { ref, console } = machine;
    const { screen, pointer, text, desktopInput, clipboard } = console;
    const power: MachinePowerPort = {
      start: async (signal) => {
        try {
          await this.change(machine, 'start', 'The start', signal);
          return { alreadyRunning: false };
        } catch (error) {
          if (error instanceof AlreadyRunningError)
            return { alreadyRunning: true };
          throw error;
        }
      },
      shutdown: (signal) =>
        this.change(machine, 'shutdown', 'The shutdown', signal),
      forceOff: (signal) =>
        this.change(machine, 'force-off', 'Forcing the machine off', signal),
      restart: (signal) =>
        this.change(machine, 'reboot', 'The restart', signal),
      pause: async (signal) => {
        try {
          await this.change(machine, 'pause', 'The pause', signal);
          return { alreadyPaused: false };
        } catch (error) {
          if (error instanceof AlreadyPausedError)
            return { alreadyPaused: true };
          throw error;
        }
      },
      resume: async (signal) => {
        try {
          await this.change(machine, 'resume', 'Resuming', signal);
          return { alreadyRunning: false };
        } catch (error) {
          if (error instanceof AlreadyRunningError)
            return { alreadyRunning: true };
          throw error;
        }
      },
    };
    return {
      power,
      reset: {
        reset: (signal) => this.change(machine, 'reset', 'The reset', signal),
      },
      screen,
      pointer,
      text,
      desktopInput,
      clipboard,
      snapshots: this.snapshotsOf(machine),
      state: {
        read: async (signal) => {
          this.assertUsable(machine);
          return {
            state: readingOf((await this.readNow(ref, signal)).state),
            health: null,
          };
        },
        waitFor: async (state, options) =>
          waitForMachineState({
            model: this.model,
            insights: this.insights,
            ref,
            state: requireAwaitedState(this.kind, state),
            ...options,
            assertAllowed: () => this.assertUsable(machine),
            isGoneWhenOff: () => machine.transient,
          }),
      },
    };
  }

  private snapshotsOf(machine: HeldMachine): MachineSnapshotPort {
    const { ref, ownerUserId } = machine;
    return {
      create: ({ name, description }, signal) =>
        this.send(machine, `Taking the snapshot "${name}"`, signal, {
          readsFirst: true,
          work: (context) =>
            this.snapshots.create(context, ref, { name, description }),
        }),
      revert: (name, signal) => {
        const subject = `Reverting to the snapshot "${name}"`;
        return this.send(machine, subject, signal, {
          readsFirst: true,
          endsConsole: 'now',
          // The snapshot may bring a stopped machine back running, which counts as a start.
          readLimit: () =>
            startLimitOf(this.features, this.limits, ownerUserId),
          work: (context) =>
            this.snapshots
              .revert(context, ref, name)
              .catch(snapshotMissing(subject)),
        });
      },
      delete: (name, signal) => {
        const subject = `Deleting the snapshot "${name}"`;
        return this.send(machine, subject, signal, {
          work: (context) =>
            this.snapshots
              .delete(context, ref, name)
              .catch(snapshotMissing(subject)),
        });
      },
    };
  }

  private async readNow(ref: MachineRef, signal?: AbortSignal) {
    const { machine } = await this.model
      .readFresh(ref, signal)
      .catch((error: unknown) => {
        signal?.throwIfAborted();
        throw machineOperationFailure('Reading the machine', error, false);
      });
    return machine;
  }

  /**
   * The owner's limit for a start whose turn has come. libvirt refuses a start
   * of a running machine, so that one ends here.
   */
  private async readStartLimit(
    { ref, ownerUserId }: HeldMachine,
    signal?: AbortSignal,
  ) {
    const { state } = await this.readNow(ref, signal);
    if (isRunning(state)) throw new AlreadyRunningError();
    return startLimitOf(this.features, this.limits, ownerUserId);
  }

  /** Hands one power change to the lifecycle service. */
  private change(
    machine: HeldMachine,
    action: MachinePowerAction,
    subject: string,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.send(machine, subject, signal, {
      endsConsole: consoleEndOf[action],
      work: (context) => this.lifecycle.perform(context, machine.ref, action),
      // A resume can open a machine that is shut off, so it has the limit of a start.
      ...((action === 'start' || action === 'resume') && {
        readLimit: () => this.readStartLimit(machine, signal),
      }),
      ...(action === 'pause' && {
        readLimit: async () => {
          const { state } = await this.readNow(machine.ref, signal);
          if (state === 'paused') throw new AlreadyPausedError();
          return undefined;
        },
      }),
    });
  }

  /**
   * Runs one change as the owner of the machine. The signal ends it only until
   * it is sent: then it is waited for, so the run knows how it ended.
   */
  private async send(
    machine: HeldMachine,
    subject: string,
    signal: AbortSignal | undefined,
    {
      work,
      readLimit,
      readsFirst = false,
      endsConsole,
    }: {
      work: (context: MachineActionContext) => Promise<unknown>;
      /** The owner's open-machine limit, read when the turn of the change has come. */
      readLimit?: () => Promise<number | undefined>;
      /** The change reads the machine at its turn and says itself when it sends something. */
      readsFirst?: boolean;
      /** Whether the console the run has is over once this ran, or when the guest gets to it. */
      endsConsole?: 'now' | 'later';
    },
  ): Promise<void> {
    const { ref, ownerUserId, actor, console } = machine;
    signal?.throwIfAborted();
    let sent = false;
    let ending: ReturnType<RunConsole['expectEnd']> | undefined;
    const noteSent = () => {
      sent = true;
      if (endsConsole) ending = console.expectEnd();
    };
    const assertAllowed = () => {
      signal?.throwIfAborted();
      this.assertUsable(machine);
      this.assertConnected(ref, subject);
    };
    const context: MachineActionContext = {
      caller: { userId: ownerUserId, scope: 'owner' },
      actor,
      assertStillAllowed: async () => {
        assertAllowed();
        if (readLimit) {
          context.maxOpenMachines = await readLimit();
          assertAllowed();
        }
        if (!readsFirst) noteSent();
      },
      beforeSnapshotChange: () => {
        assertAllowed();
        noteSent();
      },
    };
    try {
      const change = work(context);
      await (signal ? untilDone(change, () => sent, signal) : change);
    } catch (error) {
      // The host carried it out. A transient machine, for one, is gone after it.
      if (!(error instanceof MachineUnreadError)) {
        if (!sent) signal?.throwIfAborted();
        const failure = machineOperationFailure(subject, error, sent);
        if (!(
          failure instanceof TargetOperationError &&
          failure.outcome === 'uncertain'
        ))
          ending?.refused();
        throw failure;
      }
    }
    if (endsConsole === 'now') await ending?.over();
  }

  private assertConnected({ hostId }: MachineRef, subject: string) {
    if (this.model.hostStatus(hostId).state !== 'connected')
      throw new TargetOperationError(
        `${subject} failed: the host is not connected.`,
        'failed',
      );
  }

  /** Checked before every operation: the feature, the owner, and the machine while its host's snapshot is current. */
  private assertUsable(
    machine: Pick<HeldMachine, 'ref' | 'ownerUserId' | 'transient'>,
  ) {
    const { ref, ownerUserId } = machine;
    this.assertFeatureOn();
    const seen = this.summaryOf(ref);
    if (seen) machine.transient = !seen.persistent;
    const isGone =
      !seen &&
      !machine.transient &&
      this.model.snapshotOf(ref.hostId)?.live === true;
    if (isGone || this.model.ownerOf(ref) !== ownerUserId)
      throw machineNotFound();
  }

  private assertFeatureOn() {
    // A run ends with these words, so they do not name the feature by its key.
    if (!this.features.isEnabled(this.feature))
      throw new FeatureDisabledException(this.feature, this.featureOffMessage);
  }

  /**
   * Says what became of a machine that a schedule was given earlier. The host
   * comes before the owner, because a machine loses its owner with its host.
   */
  private assertReachable(machine: Parameters<typeof this.assertUsable>[0]) {
    this.assertFeatureOn();
    const host = this.hostOf(machine.ref);
    if (!host && this.model.hostsLoaded())
      throw new NotFoundException(machineUnavailable.hostRemoved);
    if (!host) throw new ConflictException(machineUnavailable.hostAway);
    try {
      this.assertUsable(machine);
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
      throw new NotFoundException(machineUnavailable.virtualMachineLost);
    }
    if (host.state !== 'connected')
      throw new ConflictException(machineUnavailable.hostAway);
  }

  private hostOf({ hostId }: MachineRef) {
    return this.model.hostStatuses().find((host) => host.hostId === hostId);
  }

  /** What Rebroid calls the machine, else its name on the host. */
  private nameOf(ref: MachineRef): string {
    const { displayName } = this.model.annotationOf(ref);
    return displayName ?? this.summaryOf(ref)?.name ?? ref.uuid;
  }

  /** The machine as its host's snapshot has it. */
  private summaryOf(ref: MachineRef) {
    return this.model
      .snapshotAll()
      .machines.find(
        ({ hostId, uuid }) => hostId === ref.hostId && uuid === ref.uuid,
      );
  }
}
