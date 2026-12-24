'use server'

import { stopAndroidDeviceSchema, switchAndroidDeviceProfileSchema } from '@rebroid/core/contracts/android-devices'
import { after } from 'next/server'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { recordApplicationAudit } from '@/server/audit/application-event'
import { PublicActionError } from '@/server/errors/public-action-error'
import { runWebMaintenance } from '@/server/maintenance/web-maintenance'
import { logger } from '@/server/observability/logger'
import { getWebSettings } from '@/server/web-settings/store'
import { isApplicationId } from '@/shared/model/application-id'
import { hasPermission } from '@/shared/permissions/permissions'
import { revalidateApplicationDetail, revalidateApplicationList } from '../../../shared'
import { orchestratorAppLifecycleClient } from '../../lifecycle-client'
import { enforceRuntimeQuotas } from '../../resource-quota'
import {
  requireApplicationPermissions,
  assertCanUseOwnedApplicationRuntime,
  requireOwnedRuntimeContext,
  getAccessibleApplication,
  ownedRuntimeControlMessage
} from '../common/action-helpers'
import { applicationTarget, switchProfileInput } from '../common/action-input'
import { requestTrackedApplicationDeletion } from './deletion-cleanup'
import type { ApplicationPowerAcknowledgement, SwitchApplicationProfileInput } from '@/shared/contracts/application'

const startInput = applicationTarget.extend({ requested: switchProfileInput })
const stopInput = applicationTarget.extend(stopAndroidDeviceSchema.shape)
const profileInput = switchAndroidDeviceProfileSchema
  .pick({ profileName: true })
  .required()
  .extend(applicationTarget.shape)

const assertValidApplicationId = (id: string) => {
  if (!isApplicationId(id)) throw new PublicActionError('Application not found.', { code: 'not_found', status: 404 })
}

export const requestApplicationStartAction = async (
  applicationId: string,
  requestedProfile?: SwitchApplicationProfileInput
) =>
  runSafeAction<ApplicationPowerAcknowledgement>(
    async () => {
      const { id, requested } = parseActionInput(startInput, { id: applicationId, requested: requestedProfile })
      // An empty profile input, such as an API body of {}, starts the current profile.
      const input = requested?.profileMode !== undefined || requested?.profileName !== undefined ? requested : undefined
      assertValidApplicationId(id)
      const { app: currentApp, user } = await assertCanUseOwnedApplicationRuntime(id, ownedRuntimeControlMessage, {
        authorize(actor) {
          if (!hasPermission(actor.permissions, 'applications:start'))
            throw new PublicActionError('You do not have permission to start applications.', {
              code: 'forbidden',
              status: 403
            })
          if (input && !hasPermission(actor.permissions, 'applications:switch-profile'))
            throw new PublicActionError('You do not have permission to switch profiles.', {
              code: 'forbidden',
              status: 403
            })
        }
      })
      await enforceRuntimeQuotas(currentApp.runtime, user.quotas)
      const command = await orchestratorAppLifecycleClient.startApplication(id, input, user.quotas.maxOpenApps)
      recordApplicationAudit(
        user.ownerUserId,
        'application.start',
        { id, name: command.name },
        input ? { profileMode: input.profileMode, profileName: input.profileName } : undefined
      )
      revalidateApplicationList()
      revalidateApplicationDetail(id)
      return {
        status: command.status,
        lifecycleStage: command.lifecycleStage,
        message: command.message,
        profile: command.profile
      }
    },
    { fallbackMessage: 'Could not start app.' }
  )

/** `restart` refuses the stop when the start that follows it would be refused for lack of disk space. */
export const requestApplicationStopAction = async (applicationId: string, options: { restart?: boolean } = {}) =>
  runSafeAction<ApplicationPowerAcknowledgement>(
    async () => {
      const { id, restart } = parseActionInput(stopInput, { id: applicationId, restart: options.restart })
      assertValidApplicationId(id)
      const user = await requireOwnedRuntimeContext(
        id,
        ownedRuntimeControlMessage,
        requireApplicationPermissions('You do not have permission to stop applications.', 'applications:stop')
      )
      const command = await orchestratorAppLifecycleClient.stopApplication(id, { restart })
      recordApplicationAudit(user.ownerUserId, 'application.stop', { id, name: command.name })
      revalidateApplicationList()
      revalidateApplicationDetail(id)
      return {
        status: command.status,
        lifecycleStage: command.lifecycleStage,
        message: command.message,
        profile: command.profile
      }
    },
    { fallbackMessage: 'Could not stop app.' }
  )

export const startApplicationsAction = async (ids: string[]) => runBulk(ids, id => requestApplicationStartAction(id))

export const stopApplicationsAction = async (ids: string[]) => runBulk(ids, id => requestApplicationStopAction(id))

export const recreateApplicationAction = async (applicationId: string) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(applicationTarget, { id: applicationId })
      assertValidApplicationId(id)
      const { app, user } = await assertCanUseOwnedApplicationRuntime(
        id,
        ownedRuntimeControlMessage,
        requireApplicationPermissions(
          'Recreating an app requires permission to start and stop it.',
          'applications:start',
          'applications:stop'
        )
      )
      await enforceRuntimeQuotas(app.runtime, user.quotas)
      const command = await orchestratorAppLifecycleClient.recreateApplication(id, user.quotas.maxOpenApps)
      recordApplicationAudit(user.ownerUserId, 'application.recreate', { id, name: command.name })
      revalidateApplicationList()
      revalidateApplicationDetail(id)
    },
    { fallbackMessage: 'Make sure the app is stopped and try again.' }
  )

export const deleteApplicationProfileAction = async (applicationId: string, savedProfileName: string) =>
  runSafeAction(
    async () => {
      const { id, profileName } = parseActionInput(profileInput, { id: applicationId, profileName: savedProfileName })
      assertValidApplicationId(id)
      const { user } = await getAccessibleApplication(
        id,
        requireApplicationPermissions(
          'You do not have permission to delete application profiles.',
          'applications:delete'
        )
      )
      const command = await orchestratorAppLifecycleClient.deleteSavedProfile(id, profileName)
      recordApplicationAudit(
        user.ownerUserId,
        'application.profile.delete',
        { id, name: command.name },
        { profileName }
      )
      revalidateApplicationList()
      revalidateApplicationDetail(id)
    },
    { fallbackMessage: 'Could not remove the saved profile.' }
  )

export const requestApplicationDeletionAction = async (applicationId: string) =>
  runSafeAction(
    async requestId => {
      const { id } = parseActionInput(applicationTarget, { id: applicationId })
      assertValidApplicationId(id)
      const { user } = await getAccessibleApplication(
        id,
        requireApplicationPermissions('You do not have permission to delete applications.', 'applications:delete')
      )
      // Keeping or removing profile data is the administrator's policy, never the caller's choice.
      const { removeDataOnDelete: removeData } = await getWebSettings()
      const { acknowledgement, jobId } = await requestTrackedApplicationDeletion(id, removeData, requestId)
      if (jobId) {
        try {
          after(async () => {
            await runWebMaintenance(jobId)
          })
        } catch {
          logger.warn('application.delete_cleanup_deferred', { requestId, applicationId: id })
        }
      }
      recordApplicationAudit(user.ownerUserId, 'application.delete', { id }, { removeData })
      revalidateApplicationList()
      revalidateApplicationDetail(id)
      return acknowledgement
    },
    { fallbackMessage: 'Could not delete app.' }
  )

export const deleteApplicationsAction = async (ids: string[]) => runBulk(ids, requestApplicationDeletionAction)
