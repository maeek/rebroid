import type Dockerode from 'dockerode';

/** One record of BuildKit, as `/system/df` lists it. */
export interface BuildCacheRecord {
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
  abortSignal?: AbortSignal,
) =>
  new Promise<T>((resolve, reject) => {
    docker.modem.dial(
      {
        path,
        method,
        abortSignal,
        statusCodes: { 200: true, 404: 'not found', 500: 'server error' },
      },
      (error, answer) => (error ? reject(error) : resolve(answer as T)),
    );
  });

export const listBuildCache = async (
  docker: Dockerode,
  signal?: AbortSignal,
) => {
  const { BuildCache } = await dial<{ BuildCache?: BuildCacheRecord[] | null }>(
    docker,
    'GET',
    '/system/df?type=build-cache',
    signal,
  );
  return BuildCache ?? [];
};

/** Also what several builds share. The engine keeps what a build uses right now. */
export const pruneBuildCache = async (
  docker: Dockerode,
  days: number,
  signal?: AbortSignal,
) => {
  const filters = days > 0 ? { until: [`${days * 24}h`] } : {};
  const query = new URLSearchParams({
    all: 'true',
    filters: JSON.stringify(filters),
  });
  const { SpaceReclaimed } = await dial<{ SpaceReclaimed?: number }>(
    docker,
    'POST',
    `/build/prune?${query}`,
    signal,
  );
  return SpaceReclaimed ?? 0;
};
