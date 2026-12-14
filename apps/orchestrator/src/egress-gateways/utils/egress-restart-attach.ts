import type { DockerEgressNetworksPort } from '../../docker/contracts/docker-egress-networks.port';
import { dockerErrorDetail } from './egress-error-detail';

export type RestartAttachDocker = Pick<
  DockerEgressNetworksPort,
  | 'listNamespaceDependents'
  | 'stopContainer'
  | 'attachContainer'
  | 'startContainer'
  | 'restartContainer'
>;

export interface RestartAttachInput {
  containerId: string;
  containerName: string;
  networkName: string;
  ipv4: string;
  /** Whether the VPN container runs now; a stopped one is only attached. Default true. */
  running?: boolean;
}

export interface RestartAttachResult {
  /** Containers sharing the VPN container's network that were restarted. */
  restarted: string[];
  /**
   * Containers sharing its network that could not be restarted: `reason` is
   * safe to show; `detail` is Docker's own error, for the log only.
   */
  notRestarted: Array<{ name: string; reason: string; detail: string }>;
}

/** Seconds Docker waits for a graceful stop before it kills the container. */
const RESTART_ATTACH_STOP_SECONDS = 10;
/** Pause before the second try to start the VPN container again. */
const START_RETRY_DELAY_MS = 2_000;

/**
 * The attach failed; `containerStopped` says whether the VPN container was
 * left stopped. The message names no Docker error, which is the cause.
 */
export class EgressRestartAttachError extends Error {
  constructor(
    message: string,
    readonly containerStopped: boolean,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'EgressRestartAttachError';
  }
}

const defaultWait = (ms: number) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });

/**
 * Attaches a running VPN container whose tunnel routes make Docker refuse a
 * new interface: stops it, attaches the egress network with its fixed
 * address, starts it again and restarts the running containers that share its
 * network namespace, which lose their network when it restarts. Docker keeps
 * an API-attached network across restarts; recreating the container drops it.
 * The container is always started again, also when the attach fails.
 */
export const restartAttach = async (
  docker: RestartAttachDocker,
  input: RestartAttachInput,
  options: { wait?: (ms: number) => Promise<void> } = {},
): Promise<RestartAttachResult> => {
  const wait = options.wait ?? defaultWait;
  const running = input.running ?? true;
  if (!running) {
    await docker.attachContainer(
      input.containerId,
      input.networkName,
      input.ipv4,
    );
    return { restarted: [], notRestarted: [] };
  }
  const dependents = (
    await docker.listNamespaceDependents(input.containerId, input.containerName)
  ).filter((dependent) => dependent.running);

  await docker.stopContainer(input.containerId, RESTART_ATTACH_STOP_SECONDS);
  let attachError: unknown = null;
  try {
    await docker.attachContainer(
      input.containerId,
      input.networkName,
      input.ipv4,
    );
  } catch (error) {
    attachError = error;
  }

  let startError: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await docker.startContainer(input.containerId);
      startError = null;
      break;
    } catch (error) {
      startError = error;
      if (attempt < 2) await wait(START_RETRY_DELAY_MS);
    }
  }
  if (startError) {
    const attached = attachError
      ? `Rebroid could not attach network ${input.networkName} and`
      : `Rebroid attached network ${input.networkName} but`;
    throw new EgressRestartAttachError(
      `${attached} could not start ${input.containerName} again. ${input.containerName} is stopped: start it yourself.`,
      true,
      {
        cause: attachError
          ? new AggregateError([attachError, startError])
          : startError,
      },
    );
  }

  const result: RestartAttachResult = { restarted: [], notRestarted: [] };
  for (const dependent of dependents) {
    try {
      await docker.restartContainer(dependent.id, RESTART_ATTACH_STOP_SECONDS);
      result.restarted.push(dependent.name);
    } catch (error) {
      result.notRestarted.push({
        name: dependent.name,
        reason: 'Docker could not restart it; the orchestrator log says why.',
        detail: dockerErrorDetail(error),
      });
    }
  }
  if (attachError)
    throw new EgressRestartAttachError(
      `Could not attach ${input.containerName} to network ${input.networkName}. ${input.containerName} is running again.`,
      false,
      { cause: attachError },
    );
  return result;
};
