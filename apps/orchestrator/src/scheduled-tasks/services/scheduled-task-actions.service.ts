import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { ScheduledTaskAction } from '@rebroid/core/contracts/scheduled-tasks';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  JOB_LOG,
  type JobLogPort,
  type JobReporter,
} from '../../job-log/contracts/job-log.port';
import type {
  PredefinedScheduledTaskContribution,
  ScheduledTaskActionContribution,
  ScheduledTaskActionPayload,
  ScheduledTaskActionRegistryPort,
} from '../contracts/scheduled-task-actions.port';

export type PredefinedScheduledTask = PredefinedScheduledTaskContribution & {
  actionType: string;
};

const silentJob: JobReporter = {
  line: () => undefined,
  progress: () => undefined,
  facts: () => undefined,
};

const unavailableErrors = new WeakSet<object>();

/** Whether an error came from running an action whose feature is off or unsupported. */
export const isActionUnavailableError = (error: unknown) =>
  typeof error === 'object' && error !== null && unavailableErrors.has(error);

/** The actions owning modules registered, and the rules for listing and running them. */
@Injectable()
export class ScheduledTaskActionsService implements ScheduledTaskActionRegistryPort {
  private readonly actions = new Map<string, ScheduledTaskActionContribution>();
  private readonly predefinedKeys = new Set<string>();

  constructor(
    private readonly features: FeatureFlagsService,
    @Inject(JOB_LOG) private readonly jobs: JobLogPort,
  ) {}

  register(action: ScheduledTaskActionContribution) {
    if (this.actions.has(action.type))
      throw new Error(
        `Scheduled task action "${action.type}" is already registered.`,
      );
    for (const { key } of action.predefined ?? []) {
      if (this.predefinedKeys.has(key))
        throw new Error(
          `Predefined scheduled task "${key}" is already registered.`,
        );
    }
    this.actions.set(action.type, action);
    for (const { key } of action.predefined ?? []) this.predefinedKeys.add(key);
  }

  /** The actions that can be chosen now: those whose feature is on. */
  listActions(): ScheduledTaskAction[] {
    return [...this.actions.values()]
      .filter((action) => this.isAvailable(action))
      .map(
        ({
          type,
          label,
          description,
          capability,
          runsOn = 'own',
          defaultHosts,
        }) => ({
          type,
          label,
          description,
          capability,
          runsOn,
          defaultHosts,
        }),
      );
  }

  /** Whether saved tasks of this type are shown: false only for a gated action whose feature is off. */
  isListed(type: string) {
    const action = this.actions.get(type);
    return !action || this.isAvailable(action);
  }

  /**
   * Validates a payload for saving. Throws for an unknown type, and for a
   * feature-gated action while its feature is off unless `allowDisabled`.
   */
  normalizePayload(
    type: string,
    payload: Record<string, unknown> | null | undefined,
    options: { allowDisabled?: boolean } = {},
  ): ScheduledTaskActionPayload {
    const action = this.actions.get(type);
    if (!action)
      throw new BadRequestException(
        `Unsupported scheduled task action: ${type}`,
      );
    if (!options.allowDisabled) this.assertAvailable(action);
    return action.normalizePayload?.(payload) ?? null;
  }

  /** Fails for a stored type no module registers and for a feature that is off. */
  async run(
    type: string,
    payload: ScheduledTaskActionPayload,
    taskName: string,
    startedByUserId?: string,
  ) {
    const task = { taskName, startedByUserId };
    const action = this.actions.get(type);
    if (!action)
      throw new Error(
        `The scheduled task action "${type}" is not available in this version.`,
      );
    this.assertAvailable(action);
    if (action.keepsOwnJobs)
      return action.run(payload, { ...task, job: silentJob });
    return this.jobs.run({ kind: type, ...task }, (job) =>
      action.run(payload, { ...task, job }),
    );
  }

  /** Whether what the action found is gone after a restart. */
  runsAfterStart(type: string) {
    return this.actions.get(type)?.runAfterStart === true;
  }

  /** Whether its tasks may not run by themselves yet. **Run now** still works. */
  isHeldBySetup(type: string) {
    return (
      this.actions.get(type)?.waitsForSetup === true &&
      this.features.isUsageSetupPending()
    );
  }

  /** Calls back when the tasks that waited for the setup may run. */
  onSetupDone(listener: () => void) {
    return this.features.onUsageSetupDone(listener);
  }

  predefinedTasks(): PredefinedScheduledTask[] {
    return [...this.actions.values()].flatMap((action) =>
      (action.predefined ?? []).map((task) => ({
        ...task,
        actionType: action.type,
      })),
    );
  }

  private isAvailable(action: ScheduledTaskActionContribution) {
    return !action.featureFlag || this.features.isEnabled(action.featureFlag);
  }

  private assertAvailable(action: ScheduledTaskActionContribution) {
    if (!action.featureFlag) return;
    try {
      this.features.assertEnabled(action.featureFlag);
    } catch (error) {
      if (typeof error === 'object' && error !== null)
        unavailableErrors.add(error);
      throw error;
    }
  }
}
