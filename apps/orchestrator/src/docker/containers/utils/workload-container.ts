import type Dockerode from 'dockerode';
import type {
  WorkloadContainer,
  WorkloadContainerListing,
  WorkloadContainerState,
} from '../../contracts/docker-workload-containers.port';
import {
  composeProjectOf,
  factsOfInspect,
  type ContainerFacts,
} from '../../utils/protected-container';

const changeAnswerLimitMs = 60_000;
const stopAnswerMarginMs = 30_000;
const maxStopAnswerMs = 10 * 60_000;
/** The engine's own stop time for a container that does not name one. */
const engineStopSeconds = 10;

const offStatuses: readonly string[] = [
  'created',
  'exited',
  'dead',
  // Podman's words.
  'configured',
  'initialized',
  'stopped',
];

const healthStates = ['healthy', 'unhealthy', 'starting'] as const;

export const stateOfInspect = ({
  State,
}: Dockerode.ContainerInspectInfo): WorkloadContainerState => {
  if (State.Paused) return 'paused';
  if (State.Restarting) return 'restarting';
  if (State.Running) return 'running';
  return offStatuses.includes(State.Status) ? 'off' : 'other';
};

export const workloadContainerOf = (
  inspect: Dockerode.ContainerInspectInfo,
): WorkloadContainer => {
  const facts = factsOfInspect(inspect);
  const status = inspect.State.Health?.Status;
  return {
    id: facts.id,
    name: facts.name,
    image: facts.image,
    composeProject: composeProjectOf(facts),
    state: stateOfInspect(inspect),
    health: healthStates.find((health) => health === status) ?? null,
    removedWhenOff: inspect.HostConfig?.AutoRemove === true,
  };
};

export const listedWorkloadContainer = (
  facts: ContainerFacts,
): WorkloadContainerListing => ({
  id: facts.id,
  name: facts.name,
  image: facts.image,
  composeProject: composeProjectOf(facts),
});

/**
 * How long the engine may take to answer. Stopping lasts up to the container's
 * own stop time, which can be endless (`-1`).
 */
export const answerLimitMs = (
  inspect: Dockerode.ContainerInspectInfo,
  stops: boolean,
) => {
  if (!stops) return changeAnswerLimitMs;
  // The engine sends it, and dockerode's types leave it out.
  const { StopTimeout } = inspect.Config as { StopTimeout?: number };
  const seconds = StopTimeout ?? engineStopSeconds;
  if (seconds < 0) return maxStopAnswerMs;
  return Math.min(seconds * 1_000 + stopAnswerMarginMs, maxStopAnswerMs);
};
