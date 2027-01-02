import { cache } from 'react'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { hostFeatures } from '@/shared/model/features/host-features'
import { orchestratorSettingsClient } from './settings/client'
import { readFeatureManifest } from './settings/feature-manifest-cache'
import type { FeatureFlagKey, FeatureFlagManifest } from '@/shared/contracts/feature-flags'

/** One page render sees one manifest; other requests share it for a moment. */
const getFeatureManifest = cache(() => readFeatureManifest(() => orchestratorSettingsClient.getFeatures()))

export const loadFeatureFlags = async (): Promise<FeatureFlagManifest | null> => {
  try {
    return await getFeatureManifest()
  } catch {
    return null
  }
}

/** Reads only while the feature is effective; the orchestrator refuses the reads of a feature that is off. */
export const readWhileOn = async <T>(key: FeatureFlagKey, read: () => Promise<T>, off: T): Promise<T> =>
  isFeatureEffective(await loadFeatureFlags(), key) ? read() : off

const refuseFeature = (response?: 'api'): never => {
  if (response === 'api') throw new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
  notFound()
}

export const requireFeature = async (key: FeatureFlagKey, response?: 'api') => {
  await connection()
  const manifest = await getFeatureManifest()
  if (!isFeatureEffective(manifest, key)) refuseFeature(response)
}

/** For what several features use: there while at least one of them is effective. */
export const requireAnyFeature = async (keys: readonly FeatureFlagKey[], response?: 'api') => {
  await connection()
  const manifest = await getFeatureManifest()
  if (!keys.some(key => isFeatureEffective(manifest, key))) refuseFeature(response)
}

/** For the pages of the hosts, which need agents and something that uses them. */
export const requireHostPages = async () => {
  await requireFeature('feature.agents')
  await requireAnyFeature(hostFeatures)
}

// Usage setup never returns to pending once it is done, so a finished setup stops asking the orchestrator.
let usageSetupDone = false

/** Whether the usage setup still waits for the initial administrator. An unreachable orchestrator never holds the console. */
export const loadUsageSetupPending = async (): Promise<boolean> => {
  if (usageSetupDone) return false
  try {
    const setup = await orchestratorSettingsClient.getUsageSetup()
    usageSetupDone = setup.status === 'done'
    return !usageSetupDone
  } catch {
    return false
  }
}
