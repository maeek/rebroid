import { Injectable, Logger } from '@nestjs/common';
import { waitForOperation } from '../../common/wait-for-operation';
import type { AutomationCommandOutcome } from '@rebroid/core/automation/command-registry';
import type { AutomationCommandResult } from '../commands/automation-command.types';
import { AutomationRun } from '../entities/automation-run.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import type { AutomationRunEventInput } from '../events/automation-run-events.types';
import {
  buildControlStepOutput,
  buildFailedStepResult,
  buildStepOutput,
  buildSuccessfulStepResult,
  type StepResultOptions,
} from './automation-runner-results';
import { AutomationStepResult } from './automation-runner.types';
import { storedStepOutput, withoutInlineImages } from './stored-step-output';
import type { AutomationOcrExchangeRecorder } from '../vision/automation-ocr.port';
import {
  createOcrExchange,
  createOcrInputPreview,
} from './automation-ocr-exchange';

const maxPendingOcrExchanges = 4;
const maxOcrExchangesPerStep = 128;

interface StepRecorderState {
  outputsByStepId: Map<string, Record<string, unknown> | null>;
}

export interface StepProgress {
  /** From 0 to 100. */
  progress?: number;
  note?: string;
}

export type StepOccurrence = Omit<StepResultOptions, 'completedAt'>;

@Injectable()
export class AutomationRunnerRecorderService {
  private readonly logger = new Logger(AutomationRunnerRecorderService.name);

  constructor(private readonly events: AutomationRunEventBus) {}

  ocrExchangeRecorder(
    run: AutomationRun,
    step: StepOccurrence,
    signal?: AbortSignal,
  ) {
    let pending = Promise.resolve();
    let queued = 0;
    const exchanges: AutomationRunEventInput[] = [];
    const warn = () => {
      this.logger.warn(
        `Could not record OCR exchange for workflow run ${run.id}.`,
      );
    };
    const record: AutomationOcrExchangeRecorder = (result, trace, image) => {
      if (
        signal?.aborted ||
        queued >= maxPendingOcrExchanges ||
        exchanges.length + queued >= maxOcrExchangesPerStep
      )
        return;
      queued++;
      pending = pending
        .then(async () => {
          if (signal?.aborted) return;
          const { request, response } = createOcrExchange(result, trace, image);
          const preview = await createOcrInputPreview(image);
          if (signal?.aborted) return;
          let message = 'OCR request failed.';
          if (response.status === 'canceled') message = 'OCR request canceled.';
          if (response.status === 'available') {
            message = `OCR returned ${response.detectionCount} text box(es).`;
          }
          exchanges.push({
            runId: run.id,
            ownerUserId: run.ownerUserId,
            type: 'vision.ocr.exchange',
            stepId: step.stepId,
            parentStepId: step.parentStepId ?? null,
            message,
            data: { path: step.path, request, response, preview },
          });
        })
        .catch(warn)
        .finally(() => {
          queued--;
        });
    };
    const publish = async () => {
      await pending;
      for (const exchange of exchanges.splice(0)) {
        if (signal?.aborted) break;
        try {
          if (!(await this.events.emitWhileRunning(exchange))) break;
        } catch {
          warn();
        }
      }
    };
    return {
      record,
      // Perception events share the same writer. Publish OCR exchanges only after the command settles.
      flush: () => {
        const writing = publish();
        return signal
          ? waitForOperation(writing, signal).catch(() => undefined)
          : writing;
      },
    };
  }

  recordActionStarted(run: AutomationRun, step: StepOccurrence) {
    return this.events.emitWhileRunning({
      runId: run.id,
      ownerUserId: run.ownerUserId,
      type: 'step.started',
      stepId: step.stepId,
      parentStepId: step.parentStepId ?? null,
      message: `Starting ${step.uses}.`,
      data: { uses: step.uses, path: step.path },
    });
  }

  async recordActionCompleted(
    run: AutomationRun,
    state: StepRecorderState,
    step: StepOccurrence,
    result: AutomationCommandResult,
  ) {
    const completedAt = new Date().toISOString();
    const output = buildStepOutput(result);
    return this.recordOutcome(
      run,
      state,
      buildSuccessfulStepResult({ ...step, completedAt }, output),
      result.summary,
    );
  }

  /**
   * Reports how far a step is, one event at a time. Only the newest report waits
   * for its turn, and `flush` has the last one stored before the step ends.
   */
  progressRecorder(run: AutomationRun, step: StepOccurrence) {
    let latest = '';
    let waiting: StepProgress | undefined;
    let writing: Promise<void> | undefined;
    const write = async () => {
      while (waiting) {
        const { note = '', progress } = waiting;
        waiting = undefined;
        try {
          await this.events.emitWhileRunning({
            runId: run.id,
            ownerUserId: run.ownerUserId,
            type: 'step.progress',
            stepId: step.stepId,
            parentStepId: step.parentStepId ?? null,
            message: note,
            data: {
              uses: step.uses,
              path: step.path,
              ...(progress !== undefined && { progress }),
            },
          });
        } catch {
          this.logger.warn(
            `Could not record the progress of step ${step.stepId} of workflow run ${run.id}.`,
          );
        }
      }
      writing = undefined;
    };
    return {
      report: (progress: StepProgress) => {
        const report = JSON.stringify([progress.progress, progress.note]);
        // Web also says that it still works when nothing changed.
        if (report === latest || report === '[null,null]') return;
        latest = report;
        waiting = progress;
        writing ??= write();
      },
      flush: async () => {
        await writing;
      },
    };
  }

  recordControlStarted(
    run: AutomationRun,
    step: StepOccurrence,
    message: string,
  ) {
    return this.events.emitWhileRunning({
      runId: run.id,
      ownerUserId: run.ownerUserId,
      type: 'step.started',
      stepId: step.stepId,
      parentStepId: step.parentStepId ?? null,
      message,
      data: { uses: step.uses, path: step.path },
    });
  }

  async recordStepFailed(
    run: AutomationRun,
    state: StepRecorderState,
    step: StepOccurrence,
    message: string,
    outcome?: AutomationCommandOutcome,
    data?: Record<string, unknown>,
  ) {
    return this.recordOutcome(
      run,
      state,
      buildFailedStepResult(
        {
          ...step,
          completedAt: new Date().toISOString(),
        },
        message,
        outcome,
        data,
      ),
      message,
    );
  }

  /** Keeps that a step at the end had nothing to work on. */
  async recordStepSkipped(
    run: AutomationRun,
    state: StepRecorderState,
    step: StepOccurrence,
    message: string,
  ) {
    return this.recordOutcome(
      run,
      state,
      {
        ...step,
        parentStepId: step.parentStepId ?? null,
        completedAt: new Date().toISOString(),
        status: 'skipped',
        output: { summary: message },
        error: null,
      },
      message,
    );
  }

  async recordControlCompleted(
    run: AutomationRun,
    state: StepRecorderState,
    step: StepOccurrence,
    output: Record<string, unknown>,
  ) {
    const completedAt = new Date().toISOString();
    const result = buildControlStepOutput(step.uses, output);
    return this.recordOutcome(
      run,
      state,
      buildSuccessfulStepResult({ ...step, completedAt }, result),
      result.summary,
    );
  }

  private async recordOutcome(
    run: AutomationRun,
    state: StepRecorderState,
    result: AutomationStepResult,
    message: string,
  ) {
    const stored = {
      ...result,
      output: result.output && storedStepOutput(result.output),
    };
    const saved = await this.events.recordStepOutcome(
      {
        runId: run.id,
        ownerUserId: run.ownerUserId,
        type: result.status === 'failed' ? 'step.failed' : 'step.completed',
        stepId: result.stepId,
        parentStepId: result.parentStepId,
        message,
        data: stored.output
          ? { uses: result.uses, output: withoutInlineImages(stored.output) }
          : { uses: result.uses },
      },
      stored,
    );
    if (saved) {
      run.error = result.error;
      state.outputsByStepId.set(result.stepId, result.output);
    }
    return saved;
  }
}
