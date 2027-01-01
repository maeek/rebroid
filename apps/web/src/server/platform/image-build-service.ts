import { supportedGappsAndroidVersions } from '@rebroid/core/android/redroid-runtime'
import 'server-only'
import { z } from 'zod'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import { runAuditedPlatformAction } from '@/server/orchestrator/platform/platform-audit'
import { assertImageNameForToken } from '@/server/orchestrator/platform/token-image-name'
import type { StartGappsBuildInput } from '@/shared/contracts/platform'

export const gappsAndroidVersionSchema = z.enum(supportedGappsAndroidVersions)

export const getImageBuildJob = async (id: string) => {
  await requireActingAdmin('api')
  return orchestratorPlatformClient.getImageBuildJob(id)
}

export const cancelImageBuild = async (id: string) => {
  return runAuditedPlatformAction({
    action: 'docker.image_build.cancel',
    response: 'api',
    operation: () => orchestratorPlatformClient.cancelImageBuild(id),
    resourceType: 'docker_image_build',
    resourceId: id
  })
}

export const startGappsBuild = async (input: StartGappsBuildInput) => {
  assertImageNameForToken(input.targetImage)
  return runAuditedPlatformAction({
    action: 'docker.image_build.gapps_patch.start',
    response: 'api',
    feature: 'feature.image-builder',
    details: { ...input },
    operation: () => orchestratorPlatformClient.startGappsBuild(input),
    resourceType: 'docker_image_build',
    resourceId: input.targetImage ?? `android-${input.androidVersion}`
  })
}

export const clearGappsCache = async (androidVersion: string) => {
  return runAuditedPlatformAction({
    action: 'docker.image_build.gapps_cache.clear',
    response: 'api',
    feature: 'feature.image-builder',
    details: { androidVersion },
    operation: () => orchestratorPlatformClient.clearGappsCache(androidVersion),
    resourceType: 'docker_image_build_cache',
    resourceId: androidVersion
  })
}
