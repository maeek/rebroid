'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { cloneStoredAppIcon } from '@/server/app-icons/store'
import { recordApplicationAudit } from '@/server/audit/application-event'
import { PublicActionError } from '@/server/errors/public-action-error'
import { logger } from '@/server/observability/logger'
import { isApplicationId } from '@/shared/model/application-id'
import { revalidateApplicationDetail, revalidateApplicationList } from '../../../shared'
import { orchestratorAppCatalogClient } from '../../catalog-client'
import { enforceRuntimeQuotas } from '../../resource-quota'
import { requireApplicationPermissions, getAccessibleApplication } from '../common/action-helpers'
import { applicationTarget } from '../common/action-input'

export const requestApplicationCloneAction = async (applicationId: string) =>
  runSafeAction(
    async requestId => {
      const { id } = parseActionInput(applicationTarget, { id: applicationId })
      if (!isApplicationId(id)) {
        throw new PublicActionError('Application not found.', { code: 'not_found', status: 404 })
      }
      const { app: source, user } = await getAccessibleApplication(
        id,
        requireApplicationPermissions('You do not have permission to create applications.', 'applications:create')
      )

      await enforceRuntimeQuotas(source.runtime, user.quotas)
      const command = await orchestratorAppCatalogClient.cloneApplication(
        id,
        {
          ownerUserId: user.ownerUserId
        },
        user.quotas.maxOpenApps,
        user
      )
      if (!isApplicationId(command.id)) throw new Error('The orchestrator returned an invalid application ID.')
      recordApplicationAudit(user.ownerUserId, 'application.clone', command, { sourceApplicationId: id })
      try {
        await cloneStoredAppIcon(id, command.id)
      } catch {
        logger.warn('application.clone_icon_failed', { requestId, applicationId: command.id })
      }
      revalidateApplicationList()
      revalidateApplicationDetail(id)
      revalidateApplicationDetail(command.id)
      return { id: command.id }
    },
    { fallbackMessage: 'Could not copy app.' }
  )
