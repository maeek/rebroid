'use server'

import { measureVolumeSizesSchema } from '@rebroid/core/contracts/docker'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { platformResourceTarget } from './action-input'
import { orchestratorPlatformClient } from './client'
import { runAuditedDockerHostAction } from './platform-audit'
import type { DockerResourceRef } from '@/shared/contracts/platform'

/** Starts measuring the named volumes of Rebroid's own host, or all of them, and returns before it is done. */
export const measurePlatformVolumeSizesAction = async (volumeNames?: string[]) =>
  runSafeAction(
    async () => {
      const names = parseActionInput(measureVolumeSizesSchema.shape.volumeNames, volumeNames)
      await requireAdmin()
      return orchestratorPlatformClient.measurePlatformVolumeSizes(names)
    },
    { fallbackMessage: 'Could not start measuring volume sizes.', logLabel: 'measurePlatformVolumeSizesAction failed' }
  )

/** Removes a volume and its data. The orchestrator refuses one in use or holding an existing device's data. */
export const removePlatformVolumeAction = async (volume: DockerResourceRef) =>
  runSafeAction(
    () => {
      const { hostId, id } = parseActionInput(platformResourceTarget, volume)
      return runAuditedDockerHostAction({
        action: 'docker.volume.remove',
        operation: () => orchestratorPlatformClient.removePlatformVolume(hostId, id),
        resourceType: 'docker_volume',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not remove volume.', logLabel: 'removePlatformVolumeAction failed' }
  )

export const removePlatformVolumesAction = async (volumes: DockerResourceRef[]) =>
  runBulk(volumes, removePlatformVolumeAction)

/** Stops the running measurement and drops the volumes waiting for it. Measured volumes keep their sizes. */
export const cancelPlatformVolumeSizeMeasurementAction = async () =>
  runSafeAction(
    async () => {
      await requireAdmin()
      return orchestratorPlatformClient.cancelPlatformVolumeSizeMeasurement()
    },
    {
      fallbackMessage: 'Could not stop measuring volume sizes.',
      logLabel: 'cancelPlatformVolumeSizeMeasurementAction failed'
    }
  )
