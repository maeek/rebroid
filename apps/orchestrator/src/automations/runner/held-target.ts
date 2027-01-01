import { ConflictException, Logger } from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import type {
  PreparedTarget,
  TargetAdapters,
  TargetBinding,
  TargetGrant,
} from '../../workflow-targets/contracts/workflow-targets.port';
import type { HeldMachine } from '../management/run-management';
import { automationPublicFailure } from './automation-public-failure';

/** A step needs the machine of a run that never had it. */
export class NoMachineError extends ConflictException {
  constructor() {
    super('The run did not get its machine.');
  }
}

/**
 * The machine of a run, which a management step can end or replace. Without it,
 * conditions still read what was last known, steps that do not need it go on,
 * and the others name the step that ended it. The reservation stays either way.
 */
export class HeldTarget implements PreparedTarget, HeldMachine {
  private readonly logger = new Logger(HeldTarget.name);
  private known: Record<string, unknown> = {};
  private endedBy: string | undefined;
  /** Hears of a machine that was taken again, because what the run may do on it can differ. */
  onHeldAgain: (target: PreparedTarget) => void = () => {};

  constructor(
    private current: PreparedTarget,
    /** Admits and prepares the same machine again. */
    private readonly prepareAgain: (
      signal: AbortSignal,
    ) => Promise<PreparedTarget>,
    /** False for a run that could not have its machine and only does the steps at its end. */
    readonly wasTaken = true,
  ) {}

  static neverTaken({
    targetProfileMode,
    targetProfileName,
  }: Omit<TargetBinding, 'targetAttachmentId'>) {
    const refuse = async () => {
      throw new NoMachineError();
    };
    return new HeldTarget(
      {
        grant: { canUseInternet: false, defaultAiCapabilities: [] },
        binding: { targetProfileMode, targetProfileName },
        conditionValues: () => ({}),
        adapters: () => {
          throw new NoMachineError();
        },
        use: refuse,
      },
      refuse,
      false,
    );
  }

  get grant() {
    return this.current.grant;
  }

  get binding() {
    return this.current.binding;
  }

  get runtimeKey() {
    return this.current.runtimeKey;
  }

  get authorizesEveryStep() {
    return !this.endedBy && this.current.authorizesEveryStep;
  }

  readonly conditionValues = () => {
    if (!this.endedBy) this.known = this.current.conditionValues();
    return this.known;
  };

  readonly adapters = (grant: TargetGrant) => {
    this.assertHeld();
    return this.current.adapters(grant);
  };

  readonly holdsDuring = (command: string) =>
    !this.endedBy && (this.current.holdsDuring?.(command) ?? false);

  readonly reauthorize = async (signal?: AbortSignal, command?: string) => {
    if (!this.endedBy) await this.current.reauthorize?.(signal, command);
  };

  readonly use = async <T>(
    grant: TargetGrant,
    signal: AbortSignal | undefined,
    operation: (adapters: TargetAdapters) => Promise<T>,
  ) => {
    this.assertHeld();
    return this.current.use(grant, signal, operation);
  };

  readonly confirm = async (signal: AbortSignal) => {
    if (!this.endedBy) await this.current.confirm?.(signal);
  };

  readonly release = async () => {
    await this.current.release?.();
  };

  remember() {
    try {
      this.conditionValues();
    } catch {
      // What was known before is better than nothing.
    }
  }

  giveUp(endedBy: string) {
    this.endedBy ??= endedBy;
  }

  async holdAgain(after: string, signal: AbortSignal) {
    const previous = this.current;
    try {
      this.current = await this.prepareAgain(signal);
    } catch (error) {
      this.giveUp(after);
      throw new ConflictException(
        `The step was done, but the run could not take its machine again: ${automationPublicFailure(error).message}`,
        { cause: error },
      );
    }
    this.endedBy = undefined;
    this.onHeldAgain(this.current);
    await previous.release?.().catch((error: unknown) => {
      this.logger.warn(
        `Could not release the machine that a step replaced: ${getErrorMessage(error)}`,
      );
    });
  }

  private assertHeld() {
    if (this.endedBy)
      throw new ConflictException(
        `The run no longer has its machine, because step "${this.endedBy}" ended it.`,
      );
  }
}
