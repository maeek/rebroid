import { getTranslations } from 'next-intl/server'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { addDeviceAction } from '@/shared/model/applications/add-device-action'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { hasPermission } from '@/shared/permissions/permissions'

/** The Add device destination the current account may use on Overview, or null when it can add none. */
export async function loadOverviewAddDevice() {
  const { permissions } = await getCurrentUserContext('api')
  const flags = await loadFeatureFlags()
  const canCreate = hasPermission(permissions, 'applications:create') && isFeatureEffective(flags, 'feature.android')
  const canEnroll =
    hasPermission(permissions, 'devices:enroll-external') && isFeatureEffective(flags, 'feature.external-devices')
  const action = addDeviceAction(canCreate, canEnroll)
  if (!action) return null
  const t = await getTranslations('platformPages.overview.addDevice')
  let label = t('chooser')
  if (canCreate && !canEnroll) label = t('managed')
  else if (canEnroll && !canCreate) label = t('external')
  return { href: action.href, label }
}
