import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  RequestTimeoutException,
} from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';
import {
  AutomationAlwaysStep,
  AutomationDefinitionStep,
  AutomationForEach,
  AutomationMachinesStep,
  AutomationRefStep,
  AutomationRepeatStep,
  AutomationSwitchStep,
  resolveStepOutcome,
  type AutomationStepOutcomeKey,
} from '@rebroid/core/automation/definition';
import { fieldReference } from '@rebroid/core/automation/command-registry';
import { isManagementStep } from '@rebroid/core/automation/management/action';
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step';
import { AutomationAiHarnessService } from '../ai/automation-ai-harness.service';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import {
  StepExpiredError,
  StepTimeLimitError,
  TargetOperationError,
  targetFailureOf,
} from '../../workflow-targets/contracts/machine-ports';
import { hasPortsFor } from '../commands/target-ports';
import type {
  AutomationCommandExecutor,
  AutomationCommandResult,
  AutomationCommandContext,
} from '../commands/automation-command.types';
import { privateStepTexts } from '../commands/private-step-texts';
import { adHocAutomationIdPrefix } from '../contracts/automation-run-kind';
import { AutomationConditionService } from '../condition/automation-condition.service';
import { forEachItems } from '../condition/for-each-items';
import { MissingFieldValueError } from '../definition/field-bindings';
import { workflowInputReference } from '../definition/workflow-inputs';
import { resolveActionInputBindings } from '../definition/automation-action-input-bindings';
import { AutomationRun } from '../entities/automation-run.entity';
import { ManagementStepsService } from '../management/management-steps.service';
import type { CreatedThing } from '../management/run-management';
import {
  createStepCommandDispatch,
  readsScreenItself,
} from './automation-step-command-dispatch';
import {
  AutomationRunnerRecorderService,
  type StepOccurrence,
} from './automation-runner-recorder.service';
import { automationPublicFailure } from './automation-public-failure';
import { joinReasons } from './automation-runner-results';
import { NoMachineError } from './held-target';
import { ChildRunStepsService } from './child-run-steps.service';
import {
  AutomationExecutionState,
  AutomationStepExecutionOptions,
  AutomationStepExecutionResult,
} from './automation-runner-execution.types';

/** A step that web does without a limit of its own ends after this long. */
const defaultManagementLimitMs = 10 * 60_000;

const stoppedExecution = { failed: false, stopped: true } as const;

/**
 * Settles when the signal aborts even if the work ignores it, so a step timeout
 * always ends the step. Work that fails at once can still say what it left behind.
 */
const untilAborted = <T>(work: Promise<T>, signal: AbortSignal) => {
  if (signal.aborted) return Promise.reject(signal.reason as Error);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => setImmediate(() => reject(signal.reason as Error));
    signal.addEventListener('abort', onAbort, { once: true });
    work
      .then((value) => {
        if (!signal.aborted) resolve(value);
      }, reject)
      .finally(() => signal.removeEventListener('abort', onAbort));
  });
};

type ActionStep = Extract<AutomationDefinitionStep, { uses: string }>;
type ActionOutcome =
  { result: AutomationCommandResult } | { error: unknown; timedOut: boolean };
type ActionEnding = 'success' | 'failure' | 'timeout';

const outcomeKeys: Record<ActionEnding, AutomationStepOutcomeKey> = {
  success: 'onSuccess',
  failure: 'onFailure',
  timeout: 'onTimeout',
};

/** Whether a wait of the command ran out. Its text never decides this, because it can quote the workflow. */
const isTimeoutError = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false;
  if (targetFailureOf(error)?.timedOut) return true;
  return (
    error instanceof RequestTimeoutException ||
    error.name === 'TimeoutError' ||
    (error.cause instanceof Error && error.cause.name === 'TimeoutError')
  );
};

/**
 * Whether a command that returned an answer still failed its step. `not_found`
 * is an answer of its own, and `uncertain` one that a workflow can check.
 */
const failsStep = ({ outcome }: AutomationCommandResult) =>
  outcome === 'failed' || outcome === 'unsupported';

/** Ends the step's own work when its timeout passes, on top of the run's cancellation. */
const stepDeadline = (
  timeoutMs: number | undefined,
  runSignal: AbortSignal,
) => {
  if (timeoutMs === undefined)
    return {
      signal: runSignal,
      deadline: undefined,
      expired: undefined,
      dispose: () => {},
    };
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new StepTimeLimitError(timeoutMs)),
    timeoutMs,
  );
  return {
    signal: AbortSignal.any([runSignal, controller.signal]),
    deadline: Date.now() + timeoutMs,
    expired: controller.signal,
    dispose: () => clearTimeout(timer),
  };
};
type StepCommandDispatch = ReturnType<typeof createStepCommandDispatch>;
type OcrExchangeRecorder = ReturnType<
  AutomationRunnerRecorderService['ocrExchangeRecorder']
>;

const usesSecretInput = (
  step: ActionStep,
  { secretInputs }: AutomationExecutionState,
) => {
  const hasSecret = (value: unknown): boolean => {
    const input = workflowInputReference(value);
    if (input !== undefined) return secretInputs?.has(input) ?? false;
    return (
      typeof value === 'object' &&
      value !== null &&
      Object.values(value).some(hasSecret)
    );
  };
  return secretInputs !== undefined && hasSecret(step.with);
};

/** Hides the error of a step with a secret, but not that the step may have been done or had no value to begin with. */
const privateError = (error: unknown) => {
  if (isMissing(error)) return error;
  return targetFailureOf(error)?.outcome === 'uncertain'
    ? new TargetOperationError(privateStepTexts.uncertain, 'uncertain')
    : new Error(privateStepTexts.failed);
};

/** Whether a field of the step takes the object that the step of `thing` created. */
const namesCreated = (
  step: ActionStep,
  { stepId, action }: CreatedThing,
): boolean => {
  const names = (value: unknown): boolean => {
    const ref = fieldReference(value);
    if (ref)
      return (
        ref.source === 'stepOutput' &&
        ref.stepId === stepId &&
        ref.outputKey === action.creates?.output
      );
    return (
      typeof value === 'object' &&
      value !== null &&
      Object.values(value).some(names)
    );
  };
  return names(step.with);
};

/** What a step is about never came to be: an object that was not created, or the machine of the run. */
const isMissing = (error: unknown): error is Error =>
  error instanceof MissingFieldValueError || error instanceof NoMachineError;

const lacksSubject = (outcome: object): outcome is { error: Error } =>
  'error' in outcome && isMissing(outcome.error);

/**
 * What a step at the end works on, one round after another. A step that names
 * the objects of two creating steps gets those that were created together.
 */
const roundsOf = (created: readonly CreatedThing[]) => {
  const byStep = [...new Set(created.map(({ stepId }) => stepId))].map((id) =>
    created.filter(({ stepId }) => stepId === id),
  );
  const count = Math.max(0, ...byStep.map(({ length }) => length));
  return Array.from({ length: count }, (_, round) =>
    byStep.map((things) => things[Math.min(round, things.length - 1)]),
  );
};

const repeatMode = ({ count, forEach }: AutomationRepeatStep) => {
  if (forEach) return 'forEach';
  return count === undefined ? 'while' : 'count';
};

const stepOccurrence = (
  stepId: string,
  uses: string,
  { path, parentStepId }: AutomationStepExecutionOptions,
) => ({
  stepId,
  uses,
  path,
  parentStepId,
  startedAt: new Date().toISOString(),
});

@Injectable()
export class AutomationStepExecutorService {
  private readonly logger = new Logger(AutomationStepExecutorService.name);

  constructor(
    private readonly registry: AutomationCommandRegistryService,
    private readonly aiHarness: AutomationAiHarnessService,
    private readonly recorder: AutomationRunnerRecorderService,
    private readonly conditions: AutomationConditionService,
    private readonly managementSteps: ManagementStepsService,
    private readonly childRuns: ChildRunStepsService,
  ) {}

  async executeSteps(
    steps: AutomationDefinitionStep[],
    state: AutomationExecutionState,
    run: AutomationRun,
    options: AutomationStepExecutionOptions,
  ): Promise<AutomationStepExecutionResult> {
    let index = 0;
    while (index < steps.length) {
      if (options.abortSignal.aborted) {
        return stoppedExecution;
      }
      const step = steps[index];
      const stepOptions = { ...options, path: `${options.path}[${index}]` };
      const result = options.cleanUpFailures
        ? await this.executeCleanUpStep(
            state,
            run,
            step,
            stepOptions,
            options.cleanUpFailures,
          )
        : await this.executeStep(state, run, step, stepOptions);
      if (result.failed || result.stopped) {
        return result;
      }
      if (result.jumpTo !== undefined) {
        const target = steps.findIndex((step) => step.id === result.jumpTo);
        // The target is in an enclosing list: unwind to it.
        if (target === -1) return result;
        index = target;
        continue;
      }
      index += 1;
    }

    return { failed: false, stopped: false };
  }

  /** Runs the steps at the end of a run, where a failure of one does not keep the others from running. */
  async executeAlways(
    step: AutomationAlwaysStep,
    state: AutomationExecutionState,
    run: AutomationRun,
    options: AutomationStepExecutionOptions & { cleanUpFailures: string[] },
  ) {
    const occurrence = stepOccurrence(step.id, 'flow.always', options);
    const started = await this.recorder.recordControlStarted(
      run,
      occurrence,
      'Starting the steps that always run.',
    );
    if (!started) return;
    await this.executeSteps(step.steps, state, run, {
      ...options,
      parentStepId: step.id,
      path: `${options.path}.steps`,
    });
    if (options.abortSignal.aborted) {
      await this.recorder.recordStepFailed(
        run,
        state,
        occurrence,
        'The steps that always run were ended before all of them were done.',
      );
      return;
    }
    const failures = options.cleanUpFailures.length;
    await this.recorder.recordControlCompleted(run, state, occurrence, {
      summary: failures
        ? `${failures} of the steps that always run failed.`
        : 'The steps that always run are done.',
      failures,
    });
  }

  private async executeCleanUpStep(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: AutomationDefinitionStep,
    options: AutomationStepExecutionOptions,
    failures: string[],
  ): Promise<AutomationStepExecutionResult> {
    try {
      const result = await this.executeStep(state, run, step, options);
      if (!result.failed) return result;
      failures.push(`step "${step.id}": ${run.error ?? 'It failed.'}`);
    } catch (error) {
      if (options.abortSignal.aborted) return stoppedExecution;
      failures.push(
        `step "${step.id}": ${automationPublicFailure(error).message}`,
      );
    }
    return { failed: false, stopped: false };
  }

  private async executeStep(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: AutomationDefinitionStep,
    options: AutomationStepExecutionOptions,
  ): Promise<AutomationStepExecutionResult> {
    if ('uses' in step) {
      return isManagementStep(step.uses) || step.uses === workflowRunUses
        ? this.executeManagementStep(state, run, step, options)
        : this.executeActionStep(state, run, step, options);
    }
    // At the end, a run that lost a right still has to tell of that. What a step does there is checked as ever.
    if (state.target.authorizesEveryStep && !options.cleanUpFailures)
      await state.target.reauthorize?.(options.abortSignal);
    if (step.type === 'condition') {
      return this.executeConditionStep(state, run, step, options);
    }
    if (step.type === 'switch') {
      return this.executeSwitchStep(state, run, step, options);
    }
    if (step.type === 'ref') {
      return this.executeRefStep(state, run, step, options);
    }
    if (step.type === 'repeat') {
      return this.executeRepeatStep(state, run, step, options);
    }
    if (step.type === 'machines') {
      return this.executeMachinesStep(state, run, step, options);
    }
    // The steps at the end are taken out before the others run. Without this, a skipped one would look done.
    throw new ConflictException(`Step "${step.id}" is not at the end.`);
  }

  private async executeActionStep(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: ActionStep,
    options: AutomationStepExecutionOptions,
  ): Promise<AutomationStepExecutionResult> {
    const usesSecret = usesSecretInput(step, state);
    const occurrence = stepOccurrence(step.id, step.uses, options);
    const started = await this.recorder.recordActionStarted(run, occurrence);
    if (!started || options.abortSignal.aborted) return stoppedExecution;
    const commands = createStepCommandDispatch(
      state,
      options,
      step.uses,
      this.registry.needsOf,
    );
    const ocrExchanges =
      run.automationId && !run.automationId.startsWith(adHocAutomationIdPrefix)
        ? this.recorder.ocrExchangeRecorder(
            run,
            occurrence,
            options.abortSignal,
          )
        : undefined;
    const timeout = stepDeadline(step.timeoutMs, options.abortSignal);
    let outcome: ActionOutcome;
    try {
      outcome = await this.runActionCommand(
        state,
        run,
        step,
        { ...options, abortSignal: timeout.signal },
        {
          usesSecret,
          commands,
          recordOcrExchange: ocrExchanges?.record,
          deadline: timeout.deadline,
        },
      );
    } finally {
      timeout.dispose();
    }
    if ('error' in outcome && timeout.expired?.aborted) {
      outcome = {
        error:
          outcome.error instanceof StepExpiredError
            ? outcome.error
            : (timeout.expired.reason as Error),
        timedOut: true,
      };
    }

    // Settle the step's device work and OCR records before its terminal event.
    await commands.drain();
    if (options.abortSignal.aborted) return stoppedExecution;
    await ocrExchanges?.flush();
    if (options.abortSignal.aborted) return stoppedExecution;
    if (options.cleanUpFailures && lacksSubject(outcome))
      return this.skipStep(state, run, occurrence, outcome);
    const recorded = await this.recordActionOutcome(
      run,
      state,
      occurrence,
      outcome,
    );
    if (!recorded) return stoppedExecution;
    return this.followActionOutcome(state, run, step, options, recorded);
  }

  /**
   * Runs a step that web does, or another workflow. At the end of a run, a step
   * about something that an earlier step created runs for each such thing that
   * is still there.
   */
  private async executeManagementStep(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: ActionStep,
    options: AutomationStepExecutionOptions,
  ): Promise<AutomationStepExecutionResult> {
    const { management, outputsByStepId } = state;
    const rounds = options.cleanUpFailures
      ? roundsOf(
          management.created.filter((thing) => namesCreated(step, thing)),
        )
      : [];
    if (rounds.length === 0)
      return this.runManagementStep(state, run, step, options);
    const left = rounds.filter(
      (things) => !things.some(({ deleted }) => deleted),
    );
    if (left.length === 0)
      return this.skipStep(
        state,
        run,
        stepOccurrence(step.id, step.uses, options),
        {
          error: new Error('What it names is already deleted.'),
        },
      );
    const errors: string[] = [];
    for (const things of left) {
      for (const { stepId, outputs } of things)
        outputsByStepId.set(stepId, outputs);
      // What may have been done to another object can still be done to this one.
      if (!things.every(({ uncertainSteps }) => uncertainSteps.has(step.id)))
        management.uncertain.delete(step.id);
      const result = await this.runManagementStep(state, run, step, options);
      if (management.uncertain.has(step.id))
        for (const { uncertainSteps } of things) uncertainSteps.add(step.id);
      if (result.stopped) return result;
      if (result.failed && run.error) errors.push(run.error);
    }
    if (errors.length === 0) return { failed: false, stopped: false };
    run.error = joinReasons(errors);
    return { failed: true, stopped: false };
  }

  private async runManagementStep(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: ActionStep,
    options: AutomationStepExecutionOptions,
  ): Promise<AutomationStepExecutionResult> {
    const { management } = state;
    const occurrence = stepOccurrence(step.id, step.uses, options);
    const started = await this.recorder.recordActionStarted(run, occurrence);
    if (!started || options.abortSignal.aborted) return stoppedExecution;
    if (management.uncertain.has(step.id))
      return this.refuseToRepeat(state, run, occurrence);
    const usesSecret = usesSecretInput(step, state);
    const progress = this.recorder.progressRecorder(run, occurrence);
    const timeout = stepDeadline(
      step.timeoutMs ??
        // The steps of another workflow have limits of their own.
        (isManagementStep(step.uses) ? defaultManagementLimitMs : undefined),
      options.abortSignal,
    );
    const atEnd = options.cleanUpFailures !== undefined;
    const succeeded = (result: AutomationCommandResult): ActionOutcome => ({
      result: usesSecret ? { summary: privateStepTexts.succeeded } : result,
    });
    const failed = (error: unknown): ActionOutcome => ({
      error: usesSecret ? privateError(error) : error,
      timedOut: isTimeoutError(error) || error instanceof StepExpiredError,
    });
    let outcome: ActionOutcome;
    let answer: Record<string, unknown> | undefined;
    let left: Promise<AutomationCommandResult> | undefined;
    try {
      if (usesSecret) await state.assertSecretAccess?.();
      const result = isManagementStep(step.uses)
        ? await this.managementSteps.execute(
            step,
            {
              id: run.id,
              ownerUserId: run.ownerUserId,
              target: state.runValues.target,
              management,
            },
            {
              read: (ref) => this.conditions.resolveValueRef(ref, state),
              signal: timeout.signal,
              atEnd,
              onProgress: ({ progress: percent, note }) => {
                // A change goes on after its step ended, which then reports nothing more.
                if (timeout.signal.aborted) return;
                progress.report({
                  progress: percent,
                  ...(!usesSecret && { note }),
                });
              },
              onLeft: (change) => {
                left = change;
              },
            },
          )
        : await this.childRuns.runWorkflow(step, state, {
            signal: timeout.signal,
            atEnd,
          });
      answer = result.data;
      outcome = succeeded(result);
    } catch (error) {
      outcome = failed(error);
    } finally {
      timeout.dispose();
    }
    if (options.abortSignal.aborted) {
      // The run ends without this step, but has to say what became of its change, above all that nobody knows.
      if (left)
        management.awaitEnd(
          left.then(succeeded, failed).then(async (ended) => {
            await progress.flush();
            await this.recordActionOutcome(run, state, occurrence, ended);
          }),
        );
      return stoppedExecution;
    }
    await progress.flush();
    if (options.cleanUpFailures && lacksSubject(outcome))
      return this.skipStep(state, run, occurrence, outcome);
    const recorded = await this.recordActionOutcome(
      run,
      state,
      occurrence,
      outcome,
    );
    if (!recorded) return stoppedExecution;
    // Later steps may use what the run does not show.
    if (usesSecret && answer)
      state.outputsByStepId.set(step.id, {
        ...answer,
        ...state.outputsByStepId.get(step.id),
      });
    return this.followActionOutcome(state, run, step, options, {
      ...recorded,
      // An output of web that is called `stop` does not stop the run.
      stop: false,
    });
  }

  /** Applies the step's outcome for how it ended: continue, stop, fail, or run the outcome's branch. */
  private async followActionOutcome(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: ActionStep,
    options: AutomationStepExecutionOptions,
    { ending, stop }: { ending: ActionEnding; stop: boolean },
  ): Promise<AutomationStepExecutionResult> {
    // A command that asks to stop the run, such as flow.stop, always wins.
    if (stop) return { failed: false, stopped: true };
    const outcome = resolveStepOutcome(step, ending);
    if (outcome === 'continue') {
      if (ending !== 'success') run.error = null;
      return { failed: false, stopped: false };
    }
    if (outcome === 'stop') {
      run.error = null;
      return { failed: false, stopped: true };
    }
    if (outcome === 'fail') {
      if (ending === 'success') {
        run.error = `Step "${step.id}" succeeded and its success outcome fails the run.`;
      }
      return { failed: true, stopped: false };
    }
    const key =
      ending === 'timeout' && !step.onTimeout
        ? 'onFailure'
        : outcomeKeys[ending];
    run.error = null;
    return this.executeSteps(outcome.steps, state, run, {
      ...options,
      parentStepId: step.id,
      path: `${options.path}.${key}`,
    });
  }

  /** Runs the step's command. Secret-bearing steps never expose their result or error. */
  private async runActionCommand(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: ActionStep,
    options: AutomationStepExecutionOptions,
    {
      usesSecret,
      commands: { dispatch, withTarget },
      recordOcrExchange,
      deadline,
    }: {
      usesSecret: boolean;
      commands: StepCommandDispatch;
      recordOcrExchange: OcrExchangeRecorder['record'] | undefined;
      deadline: number | undefined;
    },
  ): Promise<ActionOutcome> {
    try {
      const commandContext = {
        privateTextAssertion: usesSecret,
        recordOcrExchange,
      };
      const executeCommand = this.nestedCommandExecutor(
        { ...commandContext, runId: state.runId },
        options,
        { dispatch, withTarget },
      );
      const commandInput = this.actionCommandInput(step, state);
      const execute = async (ports: TargetAdapters) => {
        if (usesSecret) await state.assertSecretAccess?.();
        return this.registry.execute(step.uses, commandInput, {
          ...commandContext,
          ...ports,
          aiHarness: this.aiHarness,
          hasSecretInput: Boolean(state.secretInputs?.size),
          runId: state.runId,
          ownerUserId: run.ownerUserId,
          stepId: step.id,
          parentStepId: options.parentStepId ?? null,
          path: options.path,
          abortSignal: options.abortSignal,
          deadline,
          executeCommand,
          canExecute: (uses) =>
            hasPortsFor(
              state.target.adapters(state),
              this.registry.needsOf(uses),
            ),
          withTarget: readsScreenItself(step.uses) ? withTarget : undefined,
        });
      };
      const result = await untilAborted(
        dispatch(step.uses, options.abortSignal, execute),
        options.abortSignal,
      );
      if (!usesSecret) return { result };
      if (failsStep(result)) throw new Error(result.summary);
      return { result: { summary: privateStepTexts.succeeded } };
    } catch (error) {
      return {
        error: usesSecret ? privateError(error) : error,
        timedOut: isTimeoutError(error),
      };
    }
  }

  /** Lets an AI step's device agent run further commands on the same target. */
  private nestedCommandExecutor(
    commandContext: Pick<
      AutomationCommandContext,
      'privateTextAssertion' | 'recordOcrExchange' | 'runId'
    >,
    options: AutomationStepExecutionOptions,
    {
      dispatch,
      withTarget,
    }: Pick<StepCommandDispatch, 'dispatch' | 'withTarget'>,
  ): AutomationCommandExecutor {
    return async ({
      uses,
      input,
      signal = options.abortSignal,
      deadline,
      visionSnapshot,
    }) => {
      signal?.throwIfAborted();
      if (options.abortSignal.aborted) {
        throw new ConflictException('Automation run was canceled.');
      }
      const execute = async (ports: TargetAdapters) =>
        this.registry.execute(uses, input, {
          ...commandContext,
          ...ports,
          aiDriven: true,
          abortSignal: signal,
          deadline,
          visionSnapshot,
          withTarget: readsScreenItself(uses) ? withTarget : undefined,
        });
      return dispatch(uses, signal, execute);
    };
  }

  /** Resolves the step's input bindings and the authorized default AI capabilities. */
  private actionCommandInput(
    step: ActionStep,
    state: AutomationExecutionState,
  ) {
    const commandInput = resolveActionInputBindings(step.with, (ref) =>
      this.conditions.resolveValueRef(ref, state),
    );
    if (step.uses !== 'ai.run' || commandInput.capabilities !== undefined)
      return commandInput;
    if (state.defaultAiCapabilities === undefined) {
      throw new ConflictException(
        'Workflow authorization did not provide default AI capabilities.',
      );
    }
    return { ...commandInput, capabilities: state.defaultAiCapabilities };
  }

  private async recordActionOutcome(
    run: AutomationRun,
    state: AutomationExecutionState,
    occurrence: ReturnType<typeof stepOccurrence>,
    outcome: ActionOutcome,
  ): Promise<{ ending: ActionEnding; stop: boolean } | undefined> {
    if ('error' in outcome) {
      const { error } = outcome;
      const failure = automationPublicFailure(error);
      const operation = targetFailureOf(error);
      if (failure.redacted) {
        this.logger.warn(
          `Step ${occurrence.stepId} of automation run ${run.id} failed: ${getErrorMessage(error)}`,
        );
      }
      const saved = await this.recorder.recordStepFailed(
        run,
        state,
        occurrence,
        failure.message,
        operation?.outcome,
        ...(operation?.data ? [operation.data] : []),
      );
      if (!saved) return undefined;
      return { ending: outcome.timedOut ? 'timeout' : 'failure', stop: false };
    }
    const { result } = outcome;
    if (failsStep(result)) {
      const saved = await this.recorder.recordStepFailed(
        run,
        state,
        occurrence,
        result.summary,
        result.outcome,
        ...(result.data ? [result.data] : []),
      );
      return saved ? { ending: 'failure', stop: false } : undefined;
    }
    const saved = await this.recorder.recordActionCompleted(
      run,
      state,
      occurrence,
      result,
    );
    if (!saved) return undefined;
    return { ending: 'success', stop: result.data?.stop === true };
  }

  private async executeConditionStep(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: Extract<AutomationDefinitionStep, { type: 'condition' }>,
    options: AutomationStepExecutionOptions,
  ) {
    const matched = this.conditions.evaluate(step.condition, state);
    const recorded = await this.recorder.recordControlCompleted(
      run,
      state,
      stepOccurrence(step.id, 'flow.condition', options),
      {
        matched,
        branch: matched ? 'then' : 'else',
      },
    );
    if (!recorded) return stoppedExecution;
    return this.executeSteps(
      matched ? step.then : (step.else ?? []),
      state,
      run,
      {
        ...options,
        parentStepId: step.id,
        path: `${options.path}.${matched ? 'then' : 'else'}`,
      },
    );
  }

  private async executeSwitchStep(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: AutomationSwitchStep,
    options: AutomationStepExecutionOptions,
  ) {
    const value = this.conditions.resolveValueRef(step.value, state);
    const matchingIndex = step.cases.findIndex((item) =>
      Object.is(item.value, value),
    );
    const selectedSteps =
      matchingIndex === -1
        ? (step.default ?? [])
        : step.cases[matchingIndex].steps;
    const recorded = await this.recorder.recordControlCompleted(
      run,
      state,
      stepOccurrence(step.id, 'flow.switch', options),
      {
        value,
        matchedCaseIndex: matchingIndex === -1 ? null : matchingIndex,
        branch: matchingIndex === -1 ? 'default' : `case-${matchingIndex + 1}`,
      },
    );
    if (!recorded) return stoppedExecution;
    return this.executeSteps(selectedSteps, state, run, {
      ...options,
      parentStepId: step.id,
      path:
        matchingIndex === -1
          ? `${options.path}.default`
          : `${options.path}.cases[${matchingIndex}].steps`,
    });
  }

  private async executeRepeatStep(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: AutomationRepeatStep,
    options: AutomationStepExecutionOptions,
  ) {
    const occurrence = stepOccurrence(step.id, 'flow.repeat', options);
    let iterations = 0;
    let jumpTo: string | undefined;
    const started = await this.recorder.recordControlStarted(
      run,
      occurrence,
      'Starting repeat.',
    );
    if (!started) return stoppedExecution;
    let items: readonly unknown[] | undefined;
    try {
      items = step.forEach && this.listOf(step, step.forEach, state);
    } catch (error) {
      return this.failWithoutItems(state, run, occurrence, options, error);
    }
    const totalIterations = items?.length ?? step.count ?? step.maxIterations;
    while (iterations < totalIterations && iterations < step.maxIterations) {
      if (options.abortSignal.aborted) return stoppedExecution;
      if (step.while && !this.conditions.evaluate(step.while, state)) {
        break;
      }
      if (items)
        state.outputsByStepId.set(step.id, {
          item: items[iterations],
          index: iterations,
        });
      const result = await this.executeSteps(step.steps, state, run, {
        ...options,
        parentStepId: step.id,
        path: `${options.path}.steps[${iterations}]`,
      });
      iterations += 1;
      if (result.failed || result.stopped) {
        return result;
      }
      if (result.jumpTo !== undefined) {
        jumpTo = result.jumpTo;
        break;
      }
    }

    if (options.abortSignal.aborted) return stoppedExecution;
    const recorded = await this.recorder.recordControlCompleted(
      run,
      state,
      occurrence,
      {
        iterations,
        maxIterations: step.maxIterations,
        mode: repeatMode(step),
      },
    );
    if (!recorded) return stoppedExecution;
    return jumpTo === undefined
      ? { failed: false, stopped: false }
      : { failed: false, stopped: false, jumpTo };
  }

  /** Runs the steps of a block on its machines, each in a run of its own. */
  private async executeMachinesStep(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: AutomationMachinesStep,
    options: AutomationStepExecutionOptions,
  ): Promise<AutomationStepExecutionResult> {
    const { abortSignal: signal } = options;
    const atEnd = options.cleanUpFailures !== undefined;
    const occurrence = stepOccurrence(step.id, 'flow.machines', options);
    const started = await this.recorder.recordControlStarted(
      run,
      occurrence,
      'Starting the steps on the machines.',
    );
    if (!started) return stoppedExecution;
    if (state.management.uncertain.has(step.id))
      return this.refuseToRepeat(state, run, occurrence);
    let machines: ReturnType<ChildRunStepsService['machinesOf']>;
    try {
      machines = this.childRuns.machinesOf(step, state, { atEnd });
    } catch (error) {
      return this.failWithoutItems(state, run, occurrence, options, error);
    }
    const progress = this.recorder.progressRecorder(run, occurrence);
    const { output, error } = await this.childRuns.runOnMachines(
      step,
      machines,
      state,
      { signal, atEnd, report: progress.report },
    );
    if (signal.aborted) return stoppedExecution;
    await progress.flush();
    const recorded =
      error === undefined
        ? await this.recorder.recordControlCompleted(
            run,
            state,
            occurrence,
            output,
          )
        : await this.recorder.recordStepFailed(
            run,
            state,
            occurrence,
            error,
            'failed',
            output,
          );
    if (!recorded) return stoppedExecution;
    return { failed: error !== undefined, stopped: false };
  }

  /** Ends the run at a step that may already have been done: whatever it says about a failure, nobody knows what the first time did. */
  private async refuseToRepeat(
    state: AutomationExecutionState,
    run: AutomationRun,
    occurrence: StepOccurrence,
  ): Promise<AutomationStepExecutionResult> {
    const recorded = await this.recorder.recordStepFailed(
      run,
      state,
      occurrence,
      `Step "${occurrence.stepId}" may already have been done, so Rebroid does not do it again.`,
      'failed',
    );
    return recorded ? { failed: true, stopped: false } : stoppedExecution;
  }

  /** The entries that a For each goes through, read once before the first round. */
  private listOf(
    { id, maxIterations }: AutomationRepeatStep,
    { items, ...choice }: AutomationForEach,
    state: AutomationExecutionState,
  ) {
    const isWritten = Array.isArray(items);
    const list: unknown = isWritten
      ? items
      : this.conditions.resolveValueRef(items, state);
    if (list === undefined || list === null)
      throw new MissingFieldValueError(
        'The step that gives the list returned none.',
      );
    if (!Array.isArray(list))
      throw new BadRequestException('The value to go through is not a list.');
    const { writtenLoops } = state.management;
    if (isWritten) writtenLoops.add(id);
    return forEachItems(choice, list, maxIterations);
  }

  /** Passes over a step at the end of a run whose object or value never came to be. */
  private async skipStep(
    state: AutomationExecutionState,
    run: AutomationRun,
    occurrence: StepOccurrence,
    { error }: { error: Error },
  ): Promise<AutomationStepExecutionResult> {
    const recorded = await this.recorder.recordStepSkipped(
      run,
      state,
      occurrence,
      `Skipped. ${error.message}`,
    );
    return recorded ? { failed: false, stopped: false } : stoppedExecution;
  }

  private async failWithoutItems(
    state: AutomationExecutionState,
    run: AutomationRun,
    occurrence: StepOccurrence,
    { cleanUpFailures }: AutomationStepExecutionOptions,
    error: unknown,
  ): Promise<AutomationStepExecutionResult> {
    if (cleanUpFailures && isMissing(error))
      return this.skipStep(state, run, occurrence, { error });
    const recorded = await this.recorder.recordStepFailed(
      run,
      state,
      occurrence,
      automationPublicFailure(error).message,
    );
    return recorded ? { failed: true, stopped: false } : stoppedExecution;
  }

  private async executeRefStep(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: AutomationRefStep,
    options: AutomationStepExecutionOptions,
  ): Promise<AutomationStepExecutionResult> {
    state.refJumps ??= new Map();
    const used = state.refJumps.get(step.id) ?? 0;
    const jumped = used < step.maxJumps;
    const jumps = jumped ? used + 1 : used;
    state.refJumps.set(step.id, jumps);
    const recorded = await this.recorder.recordControlCompleted(
      run,
      state,
      stepOccurrence(step.id, 'flow.ref', options),
      {
        summary: jumped
          ? `Jumped to ${step.target} (${jumps} of ${step.maxJumps})`
          : `Jump limit reached, continued past ${step.target}`,
        jumped,
        jumps,
      },
    );
    if (!recorded) return stoppedExecution;
    return jumped
      ? { failed: false, stopped: false, jumpTo: step.target }
      : { failed: false, stopped: false };
  }
}
