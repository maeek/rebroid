import 'server-only'
import { parseActionInput } from '@/server/actions/validated-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { getAccessibleApplication, requireApplicationPermissions } from './actions/common/action-helpers'
import { applicationTarget } from './actions/common/action-input'

/**
 * Reads the live resource usage of an accessible device's runtime. The container comes from the stored device, never
 * from the caller.
 */
export const readApplicationRuntimeStats = async (
  input: { id: string },
  { response, signal }: { response?: 'api'; signal?: AbortSignal } = {}
) => {
  const { id } = parseActionInput(applicationTarget, input)
  const { app } = await getAccessibleApplication(id, {
    ...requireApplicationPermissions(
      'You do not have permission to view backend details.',
      'applications:view-backend-details'
    ),
    response
  })
  const containerId = app.runtime.containerId
  if (app.status.currentStatus !== 'running' || !containerId) {
    throw new PublicActionError('Start the device to see its live resources.', { code: 'conflict', status: 409 })
  }
  return orchestratorPlatformClient.getPlatformContainerStats(localDockerHostId, containerId, signal)
}
