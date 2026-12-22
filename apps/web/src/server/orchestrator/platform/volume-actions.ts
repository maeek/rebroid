'use server'

import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { platformResourceTarget } from './action-input'
import { orchestratorPlatformClient } from './client'
import { runAuditedPlatformAction } from './platform-audit'

const volumeNamesInput = z.array(actionId).min(1).max(1000).optional()

/** Starts measuring the named volumes, or every volume, in the background. Returns before it runs. */
export const measurePlatformVolumeSizesAction = async (volumeNames?: string[]) =>
  runSafeAction(
    async () => {
      const names = parseActionInput(volumeNamesInput, volumeNames)
      await requireAdmin()
      return orchestratorPlatformClient.measurePlatformVolumeSizes(names)
    },
    { fallbackMessage: 'Could not start measuring volume sizes.', logLabel: 'measurePlatformVolumeSizesAction failed' }
  )

/** Removes a volume and its data. The orchestrator refuses one in use or holding an existing device's data. */
export const removePlatformVolumeAction = async (volumeName: string) =>
  runSafeAction(
    () => {
      const { id } = parseActionInput(platformResourceTarget, { id: volumeName })
      return runAuditedPlatformAction({
        action: 'docker.volume.remove',
        operation: () => orchestratorPlatformClient.removePlatformVolume(id),
        resourceType: 'docker_volume',
        resourceId: id
      })
    },
    { fallbackMessage: 'Could not remove volume.', logLabel: 'removePlatformVolumeAction failed' }
  )

export const removePlatformVolumesAction = async (volumeNames: string[]) =>
  runBulk(volumeNames, removePlatformVolumeAction)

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
