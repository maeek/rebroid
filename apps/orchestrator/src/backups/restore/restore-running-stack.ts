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
  orchestratorAnswers(): Promise<boolean>;
}

/**
 * A command-line restore replaces the databases and device volumes under a
 * running stack's feet. Refuses while the orchestrator answers or device
 * runtimes run.
 */
export async function refuseRunningStack(probes: RunningStackProbes) {
  if (await probes.orchestratorAnswers())
    throw new StackRunningError(
      'The orchestrator is running. Stop Rebroid before restoring, or pass --force.',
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
