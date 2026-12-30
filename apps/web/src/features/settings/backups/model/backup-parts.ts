import { featurePresentations } from '@/shared/capabilities'
import type { BackupPresentation, FeaturePresentation } from '@/shared/capabilities/definition'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

/** What every backup holds, whichever features are on. */
const always = {
  holds: ['accounts', 'groups', 'apiTokens', 'settings'],
  keys: ['twoFactor', 'alertAddresses']
} as const satisfies BackupPresentation

type Parts<Part extends keyof BackupPresentation> = Array<NonNullable<BackupPresentation[Part]>[number]>

/**
 * What a new backup holds and leaves out, for the features that are on. Rebroid keeps the settings of a feature that
 * is off, and `featuresOff` says that the backup holds such settings too.
 */
export const backupParts = (isFeatureEnabled: (key: FeatureFlagKey) => boolean) => {
  const features = (Object.entries(featurePresentations) as [FeatureFlagKey, FeaturePresentation][]).sort(
    ([, first], [, second]) => first.order - second.order
  )
  const on = features.flatMap(([key, { backup }]) => (backup && isFeatureEnabled(key) ? [backup] : []))
  const holds: Parts<'holds'> = [...always.holds, ...on.flatMap(backup => backup.holds ?? [])]
  const keys: Parts<'keys'> = [...always.keys, ...on.flatMap(backup => backup.keys ?? [])]
  const leavesOut: Parts<'leavesOut'> = on.flatMap(backup => backup.leavesOut ?? [])
  return {
    holds,
    keys: [...new Set(keys)],
    leavesOut,
    featuresOff: features.some(([key, { backup }]) => backup?.holds && !isFeatureEnabled(key))
  }
}
