import type Dockerode from 'dockerode';
import type { BuildCacheAge } from '../contracts/engine-ports';
import { engineTime, isOlderThan } from '../contracts/unused-since';
import { hasDockerStatusCode } from '../engine/docker-error-classifier';

/** One record of BuildKit, as `/system/df` lists it. */
interface BuildCacheRecord {
  InUse?: boolean;
  Size?: number;
  CreatedAt?: string;
  LastUsedAt?: string | null;
}

/** Dockerode sends neither the type to `/system/df` nor the filters to `/build/prune`. */
const dial = <T>(
  docker: Dockerode,
  method: 'GET' | 'POST',
  path: string,
  query: Readonly<Record<string, string>>,
  abortSignal?: AbortSignal,
) =>
  new Promise<T>((resolve, reject) => {
    docker.modem.dial(
      {
        // The query goes in the options: without them, the last character of a path with a `?` is cut off.
        path: `${path}?`,
        method,
        options: { _query: query, _body: {} },
        abortSignal,
        statusCodes: { 200: true, 404: 'not found', 500: 'server error' },
      },
      (error, answer) => (error ? reject(error) : resolve(answer as T)),
    );
  });

/** Podman has no cache of builds and answers 404. */
const orNone = async <T>(answer: Promise<T>): Promise<T | null> => {
  try {
    return await answer;
  } catch (error) {
    if (hasDockerStatusCode(error, 404)) return null;
    throw error;
  }
};

export const unusedBuildCache = async (
  docker: Dockerode,
  { days }: BuildCacheAge,
  signal?: AbortSignal,
) => {
  const answer = await orNone(
    dial<{ BuildCache?: BuildCacheRecord[] | null }>(
      docker,
      'GET',
      '/system/df',
      { type: 'build-cache' },
      signal,
    ),
  );
  if (!answer) return null;
  const unused = (answer.BuildCache ?? []).filter(
    ({ InUse, LastUsedAt, CreatedAt }) =>
      !InUse &&
      isOlderThan(
        engineTime(LastUsedAt) ?? engineTime(CreatedAt),
        days,
        Date.now(),
      ),
  );
  return {
    count: unused.length,
    sizeBytes: unused.reduce((sum, { Size }) => sum + (Size ?? 0), 0),
  };
};

/** Also what several builds share. The engine keeps what a build uses right now. */
export const pruneBuildCache = async (
  docker: Dockerode,
  { days }: BuildCacheAge,
  signal?: AbortSignal,
) => {
  const filters = days > 0 ? { until: [`${days * 24}h`] } : {};
  const answer = await orNone(
    dial<{ SpaceReclaimed?: number }>(
      docker,
      'POST',
      '/build/prune',
      { all: 'true', filters: JSON.stringify(filters) },
      signal,
    ),
  );
  return answer && { freedBytes: answer.SpaceReclaimed ?? 0 };
};
