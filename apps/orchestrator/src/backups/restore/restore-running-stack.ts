/** A command-line restore found Rebroid running; nothing was changed. */
export class StackRunningError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StackRunningError';
  }
}

export interface RunningStackProbes {
  /** Names of running device runtime containers under this resource prefix. */
  runningDeviceRuntimes(): Promise<string[]>;
  /** Whether an orchestrator answers in the container that the restore runs in. */
  orchestratorAnswers(): Promise<boolean>;
  /** Names of other running containers that use the databases a restore replaces. */
  containersOnDatabases(): Promise<string[]>;
}

/**
 * A command-line restore replaces the databases and device volumes under a
 * running stack's feet. Refuses while Rebroid or device runtimes run.
 * `docker compose run` starts a container of its own, where the orchestrator of
 * the running one does not answer: the engine tells that one.
 */
export async function refuseRunningStack(probes: RunningStackProbes) {
  if (await probes.orchestratorAnswers())
    throw new StackRunningError(
      'The orchestrator is running. Stop Rebroid before restoring, or pass --force.',
    );
  const containers = await probes.containersOnDatabases();
  if (containers.length)
    throw new StackRunningError(
      `Rebroid is running in ${containers.join(', ')}. Stop it before restoring, or pass --force.`,
    );
  const runtimes = await probes.runningDeviceRuntimes();
  if (runtimes.length)
    throw new StackRunningError(
      `Device runtimes are running: ${runtimes.join(', ')}. Stop them before restoring, or pass --force.`,
    );
}

/** True when anything answers on the orchestrator's liveness endpoint. */
export const orchestratorAnswers = (url: string, timeoutMs = 2_000) =>
  fetch(url, { signal: AbortSignal.timeout(timeoutMs) }).then(
    () => true,
    () => false,
  );
