'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { authorizeVirtualMachines } from '@/server/orchestrator/virtual-machines/caller'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { isApplicationId } from '@/shared/model/application-id'
import { parseVirtualMachineRecentId } from '@/shared/model/machines/virtual-machine-links'
import { canReadApplication } from '@/shared/permissions/applications'
import { canAccessExternalDevices } from '@/shared/permissions/external-devices'
import { listVisibleRecentApps } from './service'
import { dismissStoredRecentApp, rememberStoredRecentApp } from './store'

const recentAppInput = z.object({ appId: actionId })

/** A machine's id when the user may see it. The machine must exist in the user's scope, as for a device. */
const getRecentVirtualMachineUser = async (target: { hostId: string; uuid: string }) => {
  const { caller } = await authorizeVirtualMachines('view')
  const user = await getCurrentUserContext()
  await orchestratorVirtualMachinesClient.getMachine(caller, target.hostId, target.uuid).catch(error => {
    if (error instanceof OrchestratorRequestError && error.status === 404)
      throw new PublicActionError('Machine not found.', { code: 'not_found', status: 404 })
    throw error
  })
  return user
}

const getRecentAppUser = async (appId: string) => {
  const virtualMachine = parseVirtualMachineRecentId(appId)
  if (virtualMachine) return getRecentVirtualMachineUser(virtualMachine)
  const user = await getCurrentUserContext()
  if (!isApplicationId(appId)) {
    throw new PublicActionError('Application not found.', { code: 'not_found', status: 404 })
  }
  const app = await orchestratorAppCatalogClient.getApplication(appId).catch(error => {
    if (
      !(error instanceof OrchestratorRequestError) ||
      error.status !== 404 ||
      !canAccessExternalDevices(user.permissions)
    )
      throw error
    return externalDeviceClient.get(appId, { userId: user.ownerUserId, administrator: user.isPlatformAdmin })
  })
  if (!canReadApplication(user, app.ownerUserId)) {
    throw new PublicActionError('Application not found.', { code: 'not_found', status: 404 })
  }
  return user
}

export const rememberRecentAppAction = async (id: string) => {
  const { appId } = parseActionInput(recentAppInput, { appId: id })
  const user = await getRecentAppUser(appId)
  rememberStoredRecentApp(user.ownerUserId, appId)
  return listVisibleRecentApps()
}

export const dismissRecentAppAction = async (id: string) =>
  runSafeAction(
    async () => {
      const { appId } = parseActionInput(recentAppInput, { appId: id })
      const user = await getRecentAppUser(appId)
      dismissStoredRecentApp(user.ownerUserId, appId)
    },
    { fallbackMessage: 'Could not remove the app from recent.' }
  )
