'use client'

import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import type { EngineUnavailableReason } from '@/shared/contracts/system-resources'

/**
 * Whether a page leaves the container engine's part out, because an administrator turned Docker off and there is no
 * engine to read. An engine that answers still has data to show while only the Docker pages are off.
 */
export const useEngineLeftOut = (unavailable?: EngineUnavailableReason) => {
  const docker = useFeatureFlags().getFeature('feature.docker')
  return docker?.enabled === false && (!docker.supported || unavailable !== undefined)
}
