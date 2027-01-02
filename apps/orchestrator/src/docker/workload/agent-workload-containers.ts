import { readNewestLogs } from '@rebroid/engine-adapter';
import {
  commandReachesHost,
  EngineError,
  mayHaveRun,
} from '@rebroid/engine-adapter/contracts';
import type Dockerode from 'dockerode';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import {
  actionIsDone,
  listedWorkloadContainer,
  stateOfInspect,
  workloadContainerOf,
} from '../containers/utils/workload-container';
import type { RemoteDockerHost } from '../contracts/docker-hosts.port';
import {
  WorkloadContainerError,
  type DockerWorkloadContainersPort,
  type WorkloadContainerFailure,
  type WorkloadContainerRef,
} from '../contracts/docker-workload-containers.port';
import {
  composeProjectOf,
  factsOfInspect,
  factsOfRow,
  ownNameOf,
  protectionOf,
  type RebroidIdentity,
} from '../utils/protected-container';
import { rebroidProjectsOf } from '../utils/rebroid-elsewhere';

const maxLogBytes = 64 * 1024;

/**
 * The containers of an agent's host that workflows may use. Its agent looks at
 * the container again before every change, and refuses its own and those that a
 * Rebroid manages. It stops a container within a minute, and a kill is sent
 * once, also during a restart.
 */
export const agentWorkloadContainers = (
  hostId: string,
  /** Throws while the host is unknown or away. */
  remote: () => RemoteDockerHost,
  rebroid: RebroidIdentity,
): DockerWorkloadContainersPort => {
  const host = () => {
    try {
      return remote();
    } catch (error) {
      throw readFailureOf(error);
    }
  };
  const rows = async () => {
    const { inventory } = host();
    try {
      return await inventory.listContainers();
    } catch (error) {
      throw readFailureOf(error);
    }
  };

  const inspect = async (id: string, signal?: AbortSignal) => {
    try {
      const { ports } = host();
      const found = await ports.containers.inspect({ hostId, id }, signal);
      return found.inspect as unknown as Dockerode.ContainerInspectInfo;
    } catch (error) {
      signal?.throwIfAborted();
      const failure = readFailureOf(error);
      if (
        failure instanceof WorkloadContainerError &&
        failure.reason === 'not-found'
      )
        return null;
      throw failure;
    }
  };

  const ordinary = async () => {
    const all = await rows();
    const projects = rebroidProjectsOf(all);
    const facts = all.map(factsOfRow);
    const free = await Promise.all(
      facts.map(
        async (container) =>
          container.name !== '' &&
          !projects.has(composeProjectOf(container) ?? '') &&
          (await protectionOf(container, rebroid, async () => null)) === null,
      ),
    );
    return facts.filter((_, index) => free[index]);
  };

  const checked = async (ref: WorkloadContainerRef, signal?: AbortSignal) => {
    const [found, all] = await Promise.all([inspect(ref.id, signal), rows()]);
    if (!found)
      throw new WorkloadContainerError(
        all.some(
          ({ id, names }) => id !== ref.id && ownNameOf(names) === ref.name,
        )
          ? 'replaced'
          : 'not-found',
      );
    const facts = factsOfInspect(found);
    if (facts.id !== ref.id) throw new WorkloadContainerError('replaced');
    if (facts.name !== ref.name) throw new WorkloadContainerError('renamed');
    const protection = await protectionOf(facts, rebroid, async (reference) => {
      const joined = await inspect(reference, signal);
      return joined && factsOfInspect(joined);
    });
    if (protection || rebroidProjectsOf(all).has(composeProjectOf(facts) ?? ''))
      throw new WorkloadContainerError('protected');
    return found;
  };

  const read: DockerWorkloadContainersPort['read'] = async (ref, signal) =>
    workloadContainerOf(await checked(ref, signal));

  return {
    list: async () => (await ordinary()).map(listedWorkloadContainer),

    find: async (name, signal) => {
      const listed = (await rows()).find(
        ({ names }) => ownNameOf(names) === name,
      );
      if (!listed) throw new WorkloadContainerError('not-found');
      return read({ id: listed.id, name }, signal);
    },

    read,

    change: async (ref, action, { signal, assertAllowed, onSent }) => {
      await assertAllowed(signal);
      const state = stateOfInspect(await checked(ref, signal));
      if (actionIsDone(action, state)) return { changed: false };
      const { ports } = host();
      onSent?.();
      // It was sent, so nobody withdraws it any more.
      await ports.containers[action]({ hostId, id: ref.id }).catch(
        (error: unknown) => {
          throw failureOf(error);
        },
      );
      return { changed: true };
    },

    readLogs: async (ref, { tail, signal }) => {
      await checked(ref, signal);
      try {
        const { stream } = await host().ports.containers.openLogs(
          { hostId, id: ref.id },
          { tail, sinceSeconds: null },
          signal,
        );
        const entries = await readNewestLogs(stream, maxLogBytes);
        return entries.map(({ text }) => text);
      } catch (error) {
        signal?.throwIfAborted();
        throw readFailureOf(error);
      }
    },

    run: async (
      ref,
      { command, user = null, workingDirectory = null },
      { signal, assertAllowed, onSent, timeoutMs },
    ) => {
      await assertAllowed(signal);
      const state = stateOfInspect(await checked(ref, signal));
      if (state !== 'running')
        throw new WorkloadContainerError(
          state === 'paused' ? 'paused' : 'not-running',
        );
      const { ports } = host();
      onSent?.();
      try {
        return await ports.containers.runCommand(
          { hostId, id: ref.id },
          { command: [...command], user, workingDirectory, timeoutMs },
          signal,
        );
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof EngineError && error.kind === 'timeout')
          throw new WorkloadContainerError('timeout', { cause: error });
        throw failureOf(error);
      }
    },
  };
};

const reasons: Partial<Record<EngineError['kind'], WorkloadContainerFailure>> =
  {
    'not-found': 'not-found',
    unavailable: 'engine-away',
  };

/** What went wrong, in the words of the agent where it has some: they are safe to show. */
const failureOf = (error: unknown): unknown => {
  const failure = error instanceof RequestRejectedError ? error.cause : error;
  if (failure instanceof EngineError) {
    const { kind, message } = failure;
    if (mayHaveRun(failure))
      return new WorkloadContainerError('uncertain', { cause: failure });
    if (kind === 'refused' && message === commandReachesHost)
      return new WorkloadContainerError('host-access', { cause: failure });
    const reason = reasons[kind];
    return reason
      ? new WorkloadContainerError(reason, { cause: failure })
      : new WorkloadContainerError('explained', { cause: failure });
  }
  // The host was removed or turned off.
  return error instanceof RequestRejectedError
    ? new WorkloadContainerError('engine-away', { cause: error })
    : error;
};

/** Nothing was changed, so a lost answer leaves no doubt. */
const readFailureOf = (error: unknown) => {
  const failure = failureOf(error);
  return failure instanceof WorkloadContainerError &&
    failure.reason === 'uncertain'
    ? new WorkloadContainerError('engine-away', { cause: failure.cause })
    : failure;
};
