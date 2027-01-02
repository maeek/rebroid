import type {
  DockerTaskDefaultHosts,
  ScheduledTaskPlace,
} from '@rebroid/core/contracts/scheduled-tasks';
import type { FeatureFlagKey } from '../../feature-flags/feature-flag.registry';
import type { JobReporter } from '../../job-log/contracts/job-log.port';

export const SCHEDULED_TASK_ACTIONS = Symbol('SCHEDULED_TASK_ACTIONS');

export type ScheduledTaskActionPayload = Record<string, unknown> | null;

/** What a run knows about the task that started it. */
interface ScheduledTaskRunContext {
  /** The task's name. Actions that write to the activity log use it as the actor. */
  taskName: string;
  /** The account that chose **Run now**. */
  startedByUserId?: string;
  /** Where the run says what it does. Not for an action that `keepsOwnJobs`. */
  job: JobReporter;
}

/** A task the scheduler creates once, for an action, when it first starts. */
export interface PredefinedScheduledTaskContribution {
  /** Stable key. A task with this key is never created twice. */
  key: string;
  name: string;
  enabled: boolean;
  cronExpression: string;
  /** Saved through the action's payload normalizer. */
  payload: ScheduledTaskActionPayload;
}

export interface ScheduledTaskActionContribution {
  /** Stored in the task row. Never rename it once released. */
  type: string;
  label: string;
  description: string;
  /** The feature the console lists its tasks under, or none for Rebroid itself. It gates nothing. */
  capability?: FeatureFlagKey;
  /** Where it works. Without it, on Rebroid's own machine only. */
  runsOn?: ScheduledTaskPlace;
  /** Of `docker-hosts`: where a task works that names no hosts. */
  defaultHosts?: DockerTaskDefaultHosts;
  /**
   * While the flag is off the action is not listed and its runs fail as
   * "feature disabled". Saved tasks are kept.
   */
  featureFlag?: FeatureFlagKey;
  /**
   * Validates and completes a payload when a task is saved. Throw a
   * BadRequestException for an invalid one. Without it the payload is dropped.
   */
  normalizePayload?: (
    payload: Record<string, unknown> | null | undefined,
  ) => ScheduledTaskActionPayload;
  /**
   * Receives the stored payload, which a task row can hold unnormalized, so
   * validate it again. A thrown error fails the run with its public message.
   */
  run: (
    payload: ScheduledTaskActionPayload,
    context: ScheduledTaskRunContext,
  ) => Promise<unknown>;
  predefined?: readonly PredefinedScheduledTaskContribution[];
  /** Starts a job of its own for each part of the work, such as one for each host. */
  keepsOwnJobs?: boolean;
  /**
   * Runs the enabled tasks of this action a minute after Rebroid started as
   * well, for an action that fills what is only kept in memory.
   */
  runAfterStart?: boolean;
  /**
   * It asks somebody outside this server, so its tasks do not run by
   * themselves before the administrator has finished the setup, which offers
   * to turn them off.
   */
  waitsForSetup?: boolean;
}

/**
 * Owning modules register their actions from a provider constructor, so every
 * action is known before the scheduler seeds its predefined tasks.
 */
export interface ScheduledTaskActionRegistryPort {
  /** Throws on a duplicate type or predefined key. */
  register(action: ScheduledTaskActionContribution): void;
}
