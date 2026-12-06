import { cache } from 'react'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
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
  return { ...user, ...shortcutAccess(user, manifest) }
}

function shortcutAccess(
  user: Awaited<ReturnType<typeof getCurrentUserContext>>,
  manifest: Awaited<ReturnType<typeof loadFeatureFlags>>
) {
  const externalEnabled =
    manifest?.features.some(flag => flag.key === 'feature.external-devices' && flag.effective) === true
  const externalAllowed = externalEnabled && hasPermission(user.permissions, 'devices:use-external')
  const canBrowseExternal =
    externalEnabled &&
    (user.isPlatformAdmin || externalAllowed || hasPermission(user.permissions, 'devices:enroll-external'))
  const workflowsEnabled = manifest?.features.some(flag => flag.key === 'feature.workflows' && flag.effective) === true
  return {
    externalEnabled,
    externalAllowed,
    canBrowseExternal,
    canRunWorkflows: workflowsEnabled && hasPermission(user.permissions, 'automations:run')
  }
}
export const readableExternalDeviceOptions = cache(async (userId: string, administrator: boolean) => {
  const rows = await externalDeviceClient.list({ userId, administrator })
  return rows
    .filter(row => {
      if (row.transport === 'usb') return administrator && row.ownerUserId === userId
      return administrator || row.ownerUserId === userId
    })
    .map(row => ({
      kind: 'external' as const,
      id: row.id,
      name: row.name,
      description: [row.transport.toUpperCase(), row.id].join(' · ')
    }))
})

export async function personalShortcutUser(checkOwnedExternal = true) {
  const [user, manifest] = await Promise.all([getCurrentUserContext('api'), loadFeatureFlags()])
  const access = shortcutAccess(user, manifest)
  if (checkOwnedExternal && access.externalEnabled && !access.canBrowseExternal) {
    // Match inventory admission: a read-only account must have a confirmed, owned registration.
    access.canBrowseExternal = await readableExternalDeviceOptions(user.ownerUserId, false)
      .then(owned => owned.length > 0)
      .catch(() => false)
  }
  return { ...user, ...access }
}
