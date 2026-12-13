'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorPlatformClient } from './client'

/** Queues a background measurement of every volume size. Returns before it runs. */
export const refreshPlatformVolumeSizesAction = async () =>
  runSafeAction(
    async () => {
      await requireAdmin()
      return orchestratorPlatformClient.refreshPlatformVolumeSizes()
    },
    { fallbackMessage: 'Could not queue a size measurement.', logLabel: 'refreshPlatformVolumeSizesAction failed' }
  )
