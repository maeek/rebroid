import { addDeviceAction } from '@/features/applications/pages/devices/inventory-model'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { hasPermission } from '@/shared/permissions/permissions'

/** The Add device destination the current account may use on Overview, or null when it can add none. */
export async function loadOverviewAddDevice() {
  const { permissions } = await getCurrentUserContext('api')
  const canCreate = hasPermission(permissions, 'applications:create')
  const canEnroll =
    hasPermission(permissions, 'devices:enroll-external') &&
    Boolean(
      (await loadFeatureFlags())?.features.some(flag => flag.key === 'feature.external-devices' && flag.effective)
    )
  const action = addDeviceAction(canCreate, canEnroll)
  return action && { href: action.href, label: action.href === '/devices/new' ? 'Add device' : action.label }
}
