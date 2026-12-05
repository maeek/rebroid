import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { hasPermission } from '@/shared/permissions/permissions'
import { OverviewCreationButtons } from './creation-buttons'

export async function OverviewCreationActions() {
  const { permissions } = await getCurrentUserContext('api')
  const canCreate = hasPermission(permissions, 'applications:create')
  const canEnroll =
    hasPermission(permissions, 'devices:enroll-external') &&
    (await loadFeatureFlags())?.features.some(flag => flag.key === 'feature.external-devices' && flag.effective)
  return (
    <OverviewCreationButtons
      canCreate={canCreate}
      canEnroll={Boolean(canEnroll)}
    />
  )
}
