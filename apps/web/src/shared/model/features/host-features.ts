import type { FeatureFlagKey, FeatureFlagState } from '@/shared/contracts/feature-flags'

/** What lets an administrator read the hosts: each of these lists them somewhere. */
export const hostFeatures = [
  'feature.virtual-machines',
  'feature.docker',
  'feature.agents'
] as const satisfies FeatureFlagKey[]

/**
 * Where the pages of the hosts show Docker. An agent can be given its Docker also while there is no engine anywhere yet,
 * because that agent is what brings it. Unknown features stay shown.
 */
export const dockerOnHosts = (
  docker: Pick<FeatureFlagState, 'enabled' | 'effective' | 'supported' | 'support'> | undefined
) => ({
  dockerEnabled: !docker || docker.effective || !docker.supported,
  /** Whether Rebroid's own server has an engine that is used. */
  localDocker: !docker || (docker.effective && !docker.support.throughAgents),
  /** Its pages stay away until an administrator turns it on. */
  dockerTurnedOff: docker !== undefined && !docker.enabled
})
