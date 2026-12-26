import 'server-only'
import { z } from 'zod'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { readContainerWorkspace } from '@/server/orchestrator/container-workspaces/reads'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { readRemoteDesktop } from '@/server/orchestrator/remote-desktops/reads'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { authorizeVirtualMachines } from '@/server/orchestrator/virtual-machines/caller'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { isApplicationId } from '@/shared/model/application-id'
import { parseContainerWorkspaceRecentId } from '@/shared/model/machines/container-workspace'
import { parseRemoteDesktopRecentId } from '@/shared/model/machines/remote-desktop'
import { parseVirtualMachineRecentId } from '@/shared/model/machines/virtual-machine-links'
import { canReadApplication } from '@/shared/permissions/applications'
import { canAccessExternalDevices } from '@/shared/permissions/external-devices'
import { rememberStoredRecentApp } from './store'

export const recentAppInput = z.object({ appId: actionId })

/** The orchestrator's 404 in words that name no other thing than the machine asked for. */
const machineNotFound = (error: unknown): never => {
  if (error instanceof OrchestratorRequestError && error.status === 404)
    throw new PublicActionError('Machine not found.', { code: 'not_found', status: 404 })
  throw error
}

/** A machine's id when the user may see it. The machine must exist in the user's scope, as for a device. */
const getRecentVirtualMachineUser = async (target: { hostId: string; uuid: string }) => {
  const { caller } = await authorizeVirtualMachines('view')
  const user = await getCurrentUserContext()
  await orchestratorVirtualMachinesClient.getMachine(caller, target.hostId, target.uuid).catch(machineNotFound)
  return user
}

export const getRecentAppUser = async (appId: string) => {
  const virtualMachine = parseVirtualMachineRecentId(appId)
  if (virtualMachine) return getRecentVirtualMachineUser(virtualMachine)
  const workspace = parseContainerWorkspaceRecentId(appId)
  if (workspace) {
    await readContainerWorkspace(workspace).catch(machineNotFound)
    return getCurrentUserContext()
  }
  const remoteDesktop = parseRemoteDesktopRecentId(appId)
  if (remoteDesktop) {
    await readRemoteDesktop(remoteDesktop).catch(machineNotFound)
    return getCurrentUserContext()
  }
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

/** Stores a visit to an app, device or machine the signed-in account may open. */
export const rememberRecentApp = async (id: string) => {
  const { appId } = parseActionInput(recentAppInput, { appId: id })
  const user = await getRecentAppUser(appId)
  rememberStoredRecentApp(user.ownerUserId, appId)
}
