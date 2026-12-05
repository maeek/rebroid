import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { hasPermission } from '@/shared/permissions/permissions'

export async function shortcutUser() {
  const user = await requireAutomationUser('automations:run', 'api')
  const manifest = await loadFeatureFlags()
  if (!manifest)
    throw new PublicActionError('Could not check workflow availability. Try again.', {
      code: 'upstream_unavailable',
      status: 503
    })
  if (!manifest.features.some(flag => flag.key === 'feature.workflows' && flag.effective))
    throw new PublicActionError('Workflows are unavailable.', { code: 'not_found', status: 404 })
  const externalEnabled = manifest.features.some(flag => flag.key === 'feature.external-devices' && flag.effective)
  const externalAllowed = externalEnabled && hasPermission(user.permissions, 'devices:use-external')
  const canBrowseExternal =
    externalEnabled &&
    (user.isPlatformAdmin || externalAllowed || hasPermission(user.permissions, 'devices:enroll-external'))
  return { ...user, externalAllowed, canBrowseExternal }
}
