'use server'

import { isDrmRenderDevice } from '@rebroid/core/android/redroid-runtime'
import { applyUsageSetupSchema } from '@rebroid/core/contracts/feature-flags'
import { runtimeSettingsSchema } from '@rebroid/core/contracts/settings-forms'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { forbiddenError } from '@/server/auth/permission-errors'
import { findSetupAdministrator } from '@/server/backups/setup-administrator'
import { authorizeWorkspaceTemplates } from '@/server/orchestrator/container-workspaces/caller'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { saveWorkspaceTemplateAction } from '@/server/orchestrator/container-workspaces/template-actions'
import { startImagePull } from '@/server/orchestrator/platform/image-pulls'
import { runAuditedDockerHostAction } from '@/server/orchestrator/platform/platform-audit'
import { updateScheduledTaskAction } from '@/server/orchestrator/scheduled-tasks/actions'
import { orchestratorScheduledTasksClient } from '@/server/orchestrator/scheduled-tasks/client'
import { applyUsageSetupAction, updateFeatureFlagsAction } from '@/server/orchestrator/settings/actions'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { saveRuntimeUiSettings } from '@/server/preferences/ui-settings-service'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { starterImages, type StarterImageId } from '@/shared/model/setup/starter-images'
import { imageCheckTaskKey, releaseCheckTaskKey } from './settings-facts'
import { starterTemplate } from './starter-template'
import type { FinishedSetup, FinishSetupInput, SetupFollowUp } from '@/shared/contracts/first-setup'

const finishInput = z.strictObject({
  ...applyUsageSetupSchema.pick({ revision: true, selection: true }).shape,
  android: z
    .strictObject({
      renderDevice: z.string().refine(isDrmRenderDevice).nullable(),
      inactivityTimeoutSeconds: runtimeSettingsSchema.shape.defaultInactivityTimeoutSeconds,
      downloadImage: z.boolean(),
      connectPhones: z.boolean()
    })
    .optional(),
  containers: z
    .strictObject({ images: z.array(z.enum(starterImages.map(({ id }) => id))).max(starterImages.length) })
    .optional(),
  checks: z.strictObject({ releases: z.boolean(), images: z.boolean().optional() })
}) satisfies z.ZodType<FinishSetupInput>

const saveAndroid = async ({ renderDevice, inactivityTimeoutSeconds }: NonNullable<FinishSetupInput['android']>) => {
  await saveRuntimeUiSettings({
    androidRendering: { mode: renderDevice ? 'host' : 'software', renderDevice },
    defaultInactivityTimeoutSeconds: inactivityTimeoutSeconds
  })
}

const saveChecks = async ({ releases, images }: FinishSetupInput['checks']) => {
  const wanted = new Map<string | null, boolean | undefined>([
    [releaseCheckTaskKey, releases],
    [imageCheckTaskKey, images]
  ])
  for (const task of await orchestratorScheduledTasksClient.list()) {
    const enabled = wanted.get(task.predefinedKey)
    if (enabled !== undefined && enabled !== task.enabled)
      unwrapActionResult(await updateScheduledTaskAction({ id: task.id, input: { enabled } }))
  }
}

const turnOnPhones = async () => {
  const { revision } = await orchestratorSettingsClient.getFeatures()
  unwrapActionResult(
    await updateFeatureFlagsAction({ revision, changes: [{ key: 'feature.external-devices', enabled: true }] })
  )
}

/** Starts the download and does not wait for it. */
const downloadAndroid = async () => {
  const { defaultContainerImage: image } = await orchestratorSettingsClient.getSettings()
  await runAuditedDockerHostAction({
    action: 'docker.image.pull',
    operation: adminId => startImagePull(localDockerHostId, image, adminId),
    resourceType: 'docker_image',
    target: { hostId: localDockerHostId, id: image }
  })
}

const addWorkspaces = async (ids: readonly StarterImageId[]) => {
  const { caller } = await authorizeWorkspaceTemplates()
  const { images, limits } = await containerWorkspacesClient.getCatalog(caller)
  for (const id of ids) {
    const image = images.find(offered => offered.id === id)
    if (!image) throw new Error(`The catalogue has no image ${id}.`)
    unwrapActionResult(await saveWorkspaceTemplateAction({ id: null, ...starterTemplate(image, limits) }))
  }
}

/** The setup is done by now, so what fails here is told and does not send anyone back. */
const followUp = async ({ android, containers }: FinishSetupInput): Promise<SetupFollowUp[]> => {
  const failed: SetupFollowUp[] = []
  const attempt = async (name: SetupFollowUp, wanted: boolean | undefined, run: () => Promise<void>) => {
    if (!wanted) return
    try {
      await run()
    } catch (error) {
      console.error(`The first setup could not finish "${name}".`, error)
      failed.push(name)
    }
  }
  await attempt('phones', android?.connectPhones, turnOnPhones)
  await attempt('download', android?.downloadImage, downloadAndroid)
  await attempt('containers', containers !== undefined, () => addWorkspaces(containers?.images ?? []))
  return failed
}

/**
 * Saves the whole first setup. The settings come first, because saving them twice does no harm and the checks over the
 * internet start as soon as the setup is done. Then the features are set, which finishes the setup.
 */
export const finishSetupAction = async (request: FinishSetupInput) =>
  runSafeAction<FinishedSetup>(
    async () => {
      const input = parseActionInput(finishInput, request)
      if (!(await findSetupAdministrator()))
        throw forbiddenError('Only the initial administrator can finish the setup.', 'errors.auth.adminRequired')
      const { revision, selection } = input
      const chosen: FinishSetupInput = {
        ...input,
        android: selection.includes('android') ? input.android : undefined,
        containers: selection.includes('container-workspaces') ? input.containers : undefined
      }
      if (chosen.android) await saveAndroid(chosen.android)
      await saveChecks(chosen.checks)
      unwrapActionResult(await applyUsageSetupAction({ revision, selection }))
      return { failed: await followUp(chosen) }
    },
    { fallbackMessage: 'Could not finish the setup.', logLabel: 'finishSetupAction failed' }
  )
