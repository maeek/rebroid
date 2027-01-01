import {
  ConflictException,
  Injectable,
  Logger,
  RequestTimeoutException,
} from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';
import {
  AutomationDefinitionStep,
  AutomationRefStep,
  AutomationRepeatStep,
  AutomationSwitchStep,
  resolveStepOutcome,
  type AutomationStepOutcomeKey,
} from '@rebroid/core/automation/definition';
import { AutomationAiHarnessService } from '../ai/automation-ai-harness.service';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import {
  StepExpiredError,
  StepTimeLimitError,
  targetFailureOf,
} from '../../workflow-targets/contracts/machine-ports';
import { hasPortsFor } from '../commands/target-ports';
import type {
  AutomationCommandExecutor,
  AutomationCommandResult,
  AutomationCommandContext,
} from '../commands/automation-command.types';
import { adHocAutomationIdPrefix } from '../contracts/automation-run-kind';
import { AutomationConditionService } from '../condition/automation-condition.service';
import { workflowInputReference } from '../definition/workflow-inputs';
import { resolveActionInputBindings } from '../definition/automation-action-input-bindings';
import { AutomationRun } from '../entities/automation-run.entity';
import {
  createStepCommandDispatch,
  readsScreenItself,
} from './automation-step-command-dispatch';
import { AutomationRunnerRecorderService } from './automation-runner-recorder.service';
import { automationPublicFailure } from './automation-public-failure';
import {
  AutomationExecutionState,
  AutomationStepExecutionOptions,
  AutomationStepExecutionResult,
} from './automation-runner-execution.types';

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
const stepDeadline = (step: ActionStep, runSignal: AbortSignal) => {
  if (step.timeoutMs === undefined)
    return {
      signal: runSignal,
      deadline: undefined,
      expired: undefined,
      dispose: () => {},
    };
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new StepTimeLimitError(step.timeoutMs ?? 0)),
    step.timeoutMs,
  );
  return {
    signal: AbortSignal.any([runSignal, controller.signal]),
    deadline: Date.now() + step.timeoutMs,
    expired: controller.signal,
    dispose: () => clearTimeout(timer),
  };
};
type StepCommandDispatch = ReturnType<typeof createStepCommandDispatch>;
type OcrExchangeRecorder = ReturnType<
  AutomationRunnerRecorderService['ocrExchangeRecorder']
>;

const usesSecretInput = (step: ActionStep, state: AutomationExecutionState) =>
  Object.values(step.with).some((value) => {
    const ref = workflowInputReference(value);
    return ref !== undefined && state.secretInputs?.has(ref);
  });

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
      const result = await this.executeStep(state, run, steps[index], {
        ...options,
        path: `${options.path}[${index}]`,
      });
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

  private async executeStep(
    state: AutomationExecutionState,
    run: AutomationRun,
    step: AutomationDefinitionStep,
    options: AutomationStepExecutionOptions,
  ): Promise<AutomationStepExecutionResult> {
    if ('uses' in step) {
      return this.executeActionStep(state, run, step, options);
    }
    if (state.target.authorizesEveryStep)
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
    if (step.type === 'repeat' && !step.forEach) {
      return this.executeRepeatStep(state, run, step, options);
    }
    // Runs with such a step are refused before they start. Without this, a skipped one would look done.
    throw new ConflictException(`Rebroid cannot run step "${step.id}" yet.`);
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
    const timeout = stepDeadline(step, options.abortSignal);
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
    const recorded = await this.recordActionOutcome(
      run,
      state,
      occurrence,
      outcome,
    );
    if (!recorded) return stoppedExecution;
    return this.followActionOutcome(state, run, step, options, recorded);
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
      return { result: { summary: 'Private text assertion succeeded.' } };
    } catch (error) {
      return {
        error: usesSecret ? new Error('Private text assertion failed.') : error,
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
    const totalIterations = step.count ?? step.maxIterations;
    const occurrence = stepOccurrence(step.id, 'flow.repeat', options);
    let iterations = 0;
    let jumpTo: string | undefined;
    if (!(await this.recorder.recordRepeatStarted(run, occurrence)))
      return stoppedExecution;
    while (iterations < totalIterations && iterations < step.maxIterations) {
      if (options.abortSignal.aborted) return stoppedExecution;
      if (step.while && !this.conditions.evaluate(step.while, state)) {
        break;
      }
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
        mode: step.count === undefined ? 'while' : 'count',
      },
    );
    if (!recorded) return stoppedExecution;
    return jumpTo === undefined
      ? { failed: false, stopped: false }
      : { failed: false, stopped: false, jumpTo };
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
