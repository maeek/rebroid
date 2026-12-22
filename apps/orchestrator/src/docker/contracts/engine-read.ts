import { isEngineUnavailable } from '../../common/errors/engine-unavailable';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';

/** Why a page that shows more than Docker has no engine data. */
export const engineUnavailableReasons = [
  'feature_unsupported',
  'container_engine_unavailable',
] as const;

export type EngineUnavailableReason = (typeof engineUnavailableReasons)[number];

type EngineRead<T> =
  | { data: T; unavailable?: undefined }
  | { data?: undefined; unavailable: EngineUnavailableReason };

/** The web gives up on a read after 10 seconds, so a silent engine must be named before that. */
const deadlineMs = 5_000;

/**
 * Reads the engine for a page that also shows other things. It answers with a reason when the deployment has no engine
 * or the engine is silent, and throws every other error.
 */
export async function readEngine<T>(
  features: FeatureFlagsService,
  read: () => Promise<T>,
): Promise<EngineRead<T>> {
  if (!features.isInstalled('feature.docker'))
    return { unavailable: 'feature_unsupported' };
  let timer: NodeJS.Timeout | undefined;
  const silent = new Promise<EngineRead<T>>((resolve) => {
    timer = setTimeout(
      () => resolve({ unavailable: 'container_engine_unavailable' }),
      deadlineMs,
    );
  });
  try {
    return await Promise.race([read().then((data) => ({ data })), silent]);
  } catch (error) {
    if (!isEngineUnavailable(error)) throw error;
    return { unavailable: 'container_engine_unavailable' };
  } finally {
    clearTimeout(timer);
  }
}
