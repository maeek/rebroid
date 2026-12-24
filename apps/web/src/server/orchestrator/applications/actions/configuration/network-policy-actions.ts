'use server'

import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { recordApplicationAudit } from '@/server/audit/application-event'
import { recordAuditEvent } from '@/server/audit/events'
import { PublicActionError } from '@/server/errors/public-action-error'
import { hasPermission } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../../../current-user'
import { requireFeature } from '../../../features'
import { OrchestratorRequestError } from '../../../request'
import { revalidateApplicationDetail, revalidateApplicationList } from '../../../shared'
import { orchestratorAppCatalogClient } from '../../catalog-client'
import { orchestratorAppNetworkPolicyClient } from '../../network-policy-client'
import { sanitizeAndroidApplicationForUser } from '../../safety'
import { requireApplicationPermissions, getAccessibleApplication } from '../common/action-helpers'
import { applicationTarget, networkPolicyInput } from '../common/action-input'
import { validationMessages } from './create-application-error'
import type { UpdateNetworkPolicyInput } from '@/shared/contracts/application'

export const updateNetworkPolicyAction = async (applicationId: string, input: UpdateNetworkPolicyInput) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(applicationTarget, { id: applicationId })
      const { user } = await getAccessibleApplication(
        id,
        requireApplicationPermissions(
          'You do not have permission to configure network access.',
          'applications:configure-egress'
        )
      )
      const policy = parseActionInput(networkPolicyInput, input, {
        message: 'Invalid network policy settings.',
        fieldMessages: validationMessages
      })
      const command = await orchestratorAppNetworkPolicyClient
        .updateNetworkPolicy(id, policy, hasPermission(user.permissions, 'applications:use-internet'))
        .catch((error: unknown) => {
          if (error instanceof OrchestratorRequestError && error.details?.code === 'network_egress_forbidden') {
            throw new PublicActionError('You do not have permission to allow broad internet access.', {
              code: 'forbidden',
              status: 403
            })
          }
          throw error
        })
      recordApplicationAudit(
        user.ownerUserId,
        'application.network.update',
        { id, name: command.name },
        {
          networkPolicyEnabled: policy.networkPolicyEnabled,
          networkPolicyAllowInternet: policy.networkPolicyAllowInternet,
          allowCidrsCount: policy.networkPolicyAllowCidrs?.length ?? 0
        }
      )
      revalidateApplicationList()
      revalidateApplicationDetail(id)
      const app = await orchestratorAppCatalogClient.getApplication(id)
      return sanitizeAndroidApplicationForUser(app, user)
    },
    {
      fallbackMessage: 'Could not save network policy. Restricted access requires the Firewall feature to be enabled.',
      logLabel: 'updateNetworkPolicyAction failed'
    }
  )

export const applyNetworkPolicyAction = async (applicationId: string) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(applicationTarget, { id: applicationId })
      const { user } = await getAccessibleApplication(
        id,
        requireApplicationPermissions(
          'You do not have permission to apply network policy.',
          'applications:configure-egress'
        )
      )
      const command = await orchestratorAppNetworkPolicyClient.applyNetworkPolicy(id)
      recordApplicationAudit(user.ownerUserId, 'application.network.apply', { id, name: command.name })
      revalidateApplicationDetail(id)
      const app = await orchestratorAppCatalogClient.getApplication(id)
      return sanitizeAndroidApplicationForUser(app, user)
    },
    {
      fallbackMessage: 'Could not apply network policy. Restricted access requires the Firewall feature to be enabled.',
      logLabel: 'applyNetworkPolicyAction failed'
    }
  )

export const applyNetworkPoliciesAction = async (ids: string[]) => runBulk(ids, applyNetworkPolicyAction)

export const reconcileNetworkPoliciesAction = async () => {
  const user = await getCurrentUserContext()
  if (!user.isPlatformAdmin) {
    throw new PublicActionError('You do not have permission to reconcile all network policies.', {
      code: 'forbidden',
      status: 403
    })
  }
  await requireFeature('feature.firewall')
  const result = await orchestratorAppNetworkPolicyClient.reconcileNetworkPolicies()
  recordAuditEvent({
    actorUserId: user.ownerUserId,
    actorLabel: user.ownerUserId,
    category: 'application',
    action: 'application.network.reconcile',
    resourceType: 'network_policy'
  })
  return result
}
