'use server'

import { measureVolumeSizesSchema } from '@rebroid/core/contracts/docker'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { serverAction } from '@/server/actions/server-action'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { platformResourceTarget } from './action-input'
import { orchestratorPlatformClient as client } from './client'
import { dockerHostAction } from './platform-audit'
import type { DockerResourceRef } from '@/shared/contracts/platform'

/** Starts measuring the named volumes of Rebroid's own host, or all of them, and returns before it is done. */
export const measurePlatformVolumeSizesAction = serverAction({
  access: () => requireActingAdmin(),
  input: measureVolumeSizesSchema.shape.volumeNames,
  failure: 'Could not start measuring volume sizes.',
  run: volumeNames => client.measurePlatformVolumeSizes(volumeNames)
})

/** Removes a volume and its data. The orchestrator refuses one in use or holding an existing device's data. */
export const removePlatformVolumeAction = dockerHostAction({
  input: platformResourceTarget,
  failure: 'Could not remove volume.',
  action: 'docker.volume.remove',
  resourceType: 'docker_volume',
  operation: ({ hostId, id }) => client.removePlatformVolume(hostId, id)
})

export const removePlatformVolumesAction = async (volumes: DockerResourceRef[]) =>
  runBulk(volumes, removePlatformVolumeAction)

/** Stops the running measurement and drops the volumes waiting for it. Measured volumes keep their sizes. */
export const cancelPlatformVolumeSizeMeasurementAction = async () =>
  runSafeAction(
    async () => {
      await requireActingAdmin()
      return client.cancelPlatformVolumeSizeMeasurement()
    },
    { fallbackMessage: 'Could not stop measuring volume sizes.' }
  )
