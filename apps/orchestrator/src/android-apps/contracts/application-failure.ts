/**
 * Why a managed device stopped making progress. The code is set where the
 * failure is caught, never derived from message text afterwards.
 */
export const applicationFailureCodes = [
  'container_command_failed',
  'container_exited',
  'container_oom_killed',
  'container_missing',
  'startup_command_finished',
  'container_engine_unavailable',
  'operation_timed_out',
  'lifecycle_interrupted',
  'cleanup_failed',
  'runtime_image_missing',
  'unknown',
] as const;

export type ApplicationFailureCode = (typeof applicationFailureCodes)[number];

/** The operation that was running when the failure happened. */
export const applicationFailureOperations = [
  'provision',
  'start',
  'install_apk',
  'stop',
  'remove',
  'recreate',
  'runtime',
] as const;

export type ApplicationFailureOperation =
  (typeof applicationFailureOperations)[number];
