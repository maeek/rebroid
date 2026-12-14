'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorPlatformClient } from './client'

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
