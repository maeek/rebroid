import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';

/** How a run went, for the steps that always run at its end. */
interface RunEnding {
  outcome: 'success' | 'failed' | 'canceled';
  error: string | null;
  /** Names of what the run created and did not delete. */
  leftBehind: readonly string[];
}

/** What a run knows about itself besides its steps, its inputs and its machine. */
export interface RunValues {
  startedAt: Date;
  /** What a field that names a machine gets for this one. */
  target: WorkflowTargetRef | null;
  ending?: RunEnding;
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

/** The `run` part of the run context. Day and time follow the clock of this process, as schedules do. */
export const runContextOf = ({ startedAt, ending }: RunValues) => ({
  date: [
    startedAt.getFullYear(),
    twoDigits(startedAt.getMonth() + 1),
    twoDigits(startedAt.getDate()),
  ].join('-'),
  time: `${twoDigits(startedAt.getHours())}:${twoDigits(startedAt.getMinutes())}`,
  ...(ending && {
    failed: ending.outcome === 'failed',
    outcome: ending.outcome,
    error: ending.error,
    leftBehind: ending.leftBehind.join(', '),
  }),
});
