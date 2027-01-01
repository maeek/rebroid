import {
  runPictureMaxSide,
  type AutomationRunEvent,
  type AutomationRunEventPage,
  type AutomationRunPicture,
  type AutomationStepResult,
} from '@rebroid/core/contracts/automation-runs';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { parseImageDataUrl } from '../../common/image-data-url';
import { optimizeAiScreenshot } from '../ai/automation-ai-screenshot.utils';
import {
  AutomationRun,
  AutomationRunStatus,
} from '../entities/automation-run.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';

/** Web waits 30 s for an answer. A machine can take longer for work that was sent to it. */
const cancellationAnswerMs = 20_000;
/** When a run still does the steps that always run at its end, which can take minutes. */
const cleanUpAnswerMs = 2_000;

/** Null without a picture, also when the history left it out because of its size. */
const screenshotOf = (output: AutomationStepResult['output']) => {
  const dataUrl = output?.dataUrl;
  return typeof dataUrl === 'string' && parseImageDataUrl(dataUrl)
    ? dataUrl
    : null;
};

/** One owned run: its detail, cancellation, shortcut viewer result and event reads. */
@Injectable()
export class AutomationRunDetailsService {
  constructor(
    private readonly runs: AutomationRunsRepository,
    private readonly runner: AutomationRunnerService,
    private readonly events: AutomationRunEventBus,
    private readonly mapper: AutomationsDtoMapper,
    private readonly targetApplications: AutomationTargetApplicationService,
  ) {}

  async getRun(ownerUserId: string, id: string) {
    return this.runDetails(await this.getOwnedRun(ownerUserId, id));
  }

  /** The newest picture that a step of the run took, made small for an AI model. */
  async getRunPicture(
    ownerUserId: string,
    id: string,
    maxSide = runPictureMaxSide,
  ): Promise<AutomationRunPicture> {
    const { stepResults } = this.mapper.run(
      await this.getOwnedRun(ownerUserId, id),
    );
    const step = [...stepResults]
      .reverse()
      .find(({ output }) => screenshotOf(output));
    if (!step) return { picture: null };
    const { dataUrl } = await optimizeAiScreenshot(
      {
        dataUrl: screenshotOf(step.output)!,
        mimeType: 'image/png',
        capturedAt: step.completedAt,
      },
      maxSide,
    );
    const { mimeType, buffer } = parseImageDataUrl(dataUrl)!;
    return {
      picture: {
        stepId: step.stepId,
        mimeType,
        data: buffer.toString('base64'),
      },
    };
  }

  async runDetails(run: AutomationRun) {
    const result = await this.answer(run);
    if (run.status !== AutomationRunStatus.Failed) return result;
    const failure = await this.events.findFailureDetails(
      run.ownerUserId,
      run.id,
    );
    return { ...result, ...failure };
  }

  async assertShortcutViewerTarget(
    ownerUserId: string,
    runId: string,
    targetDeviceId: string,
  ) {
    const run = await this.runs.findMetadataByOwnerAndId(ownerUserId, runId);
    if (
      !run?.shortcutId ||
      run.targetDeviceId !== targetDeviceId ||
      run.targetKind === 'external'
    ) {
      throw new NotFoundException('Shortcut run not found for this app.');
    }
    if (run.status !== AutomationRunStatus.Success || !run.shortcutRuntimeKey) {
      throw new ConflictException(
        'The shortcut has no completed viewer result.',
      );
    }
    await this.targetApplications.assertShortcutRuntime(
      ownerUserId,
      targetDeviceId,
      run.shortcutRuntimeKey,
    );
  }

  /** Answers with the run as it is when its cancellation takes long. The run then ends later. */
  async cancelRun(ownerUserId: string, id: string) {
    const cancellation = this.runner.cancel(ownerUserId, id);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cleanUpTimer: ReturnType<typeof setTimeout> | undefined;
    const patience = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), cancellationAnswerMs);
      // The page then offers to stop the clean-up too.
      cleanUpTimer = setTimeout(() => {
        if (this.runner.isCleaningUp(id)) resolve(undefined);
      }, cleanUpAnswerMs);
    });
    const canceled = await Promise.race([cancellation, patience]).finally(
      () => {
        clearTimeout(timer);
        clearTimeout(cleanUpTimer);
      },
    );
    // The runner logs and retries a cancellation that fails.
    cancellation.catch(() => undefined);
    const run = await this.runs.findByOwnerAndId(ownerUserId, id);
    if (run) return this.answer(run);
    return this.mapper.run(canceled ?? (await cancellation));
  }

  private async answer(run: AutomationRun) {
    const isActive = run.completedAt === null;
    const [children, parent] = await Promise.all([
      this.runs.listChildren(run.ownerUserId, run.id),
      run.parentRunId
        ? this.runs.findMetadataByOwnerAndId(run.ownerUserId, run.parentRunId)
        : null,
    ]);
    return {
      ...this.mapper.run(run, parent?.automationId),
      ...(children.length > 0 && {
        children: children.map(({ run: child, automationName }) =>
          this.mapper.childRun(child, automationName),
        ),
      }),
      ...(isActive && this.runner.isCleaningUp(run.id) && { cleaningUp: true }),
    };
  }

  async listRunConversationEvents(
    ownerUserId: string,
    runId: string,
  ): Promise<AutomationRunEvent[]> {
    await this.assertOwnedRun(ownerUserId, runId);
    return this.events.listConversationEvents(ownerUserId, [runId]);
  }

  async listRunEventPage(
    ownerUserId: string,
    runId: string,
    after: number,
  ): Promise<AutomationRunEventPage> {
    await this.assertOwnedRun(ownerUserId, runId);
    return this.events.listPage(ownerUserId, runId, after);
  }

  private async getOwnedRun(ownerUserId: string, id: string) {
    const run = await this.runs.findByOwnerAndId(ownerUserId, id);
    if (!run) {
      throw new NotFoundException(`Automation run "${id}" was not found.`);
    }
    return run;
  }

  private async assertOwnedRun(ownerUserId: string, id: string) {
    if (!(await this.runs.existsForOwner(ownerUserId, id))) {
      throw new NotFoundException(`Automation run "${id}" was not found.`);
    }
  }
}
