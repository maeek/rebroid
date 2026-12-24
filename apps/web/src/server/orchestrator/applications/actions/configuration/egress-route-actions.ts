'use server'

import { updateAndroidDeviceEgressRouteSchema } from '@rebroid/core/contracts/android-devices'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { recordApplicationAudit } from '@/server/audit/application-event'
import { PublicActionError } from '@/server/errors/public-action-error'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { loadFeatureFlags } from '../../../features'
import { OrchestratorRequestError } from '../../../request'
import { revalidateApplicationDetail, revalidateApplicationList } from '../../../shared'
import { orchestratorAppCatalogClient } from '../../catalog-client'
import { orchestratorAppNetworkPolicyClient } from '../../network-policy-client'
import { sanitizeAndroidApplicationForUser } from '../../safety'
import { getAccessibleApplication, requireApplicationPermissions } from '../common/action-helpers'
import { applicationTarget } from '../common/action-input'

const routeInput = updateAndroidDeviceEgressRouteSchema.extend(applicationTarget.shape)

const missingGatewayMessage = 'This egress gateway no longer exists. Choose another one.'

/**
 * The orchestrator words its refusals for the device owner: a feature turned off meanwhile, or a device that is
 * starting or has another network change in progress.
 */
const explainedRouteFailure = (error: unknown) => {
  if (!(error instanceof OrchestratorRequestError) || error.details?.transport) return error
  if (error.status === 400 && error.details?.code === 'validation' && error.details.fields?.includes('gatewayId')) {
    return new PublicActionError(missingGatewayMessage, {
      code: 'validation',
      status: 400,
      fieldErrors: { gatewayId: [missingGatewayMessage] }
    })
  }
  const message = error.message.trim()
  if (error.details?.code === 'conflict' && message) {
    return new PublicActionError(message, { code: 'conflict', status: 409 })
  }
  return error
}

/**
 * Routes a managed device through an egress gateway, or sends it Direct with null. A running device switches
 * straight away; open connections drop. Sending a device Direct works while the feature is off.
 */
export const setEgressRouteAction = async (applicationId: string, gatewayId: string | null) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(routeInput, { id: applicationId, gatewayId })
      const { app, user } = await getAccessibleApplication(
        input.id,
        requireApplicationPermissions(
          'You do not have permission to change how this device reaches the internet.',
          'applications:configure-egress',
          'applications:use-egress-gateways'
        )
      )
      if (input.gatewayId && !isFeatureEffective(await loadFeatureFlags(), 'feature.egress-gateways')) {
        throw new PublicActionError('The Egress gateways feature is off.', { code: 'conflict', status: 409 })
      }
      const result = await orchestratorAppNetworkPolicyClient
        .setEgressRoute(input.id, input.gatewayId)
        .catch((error: unknown) => {
          throw explainedRouteFailure(error)
        })
      recordApplicationAudit(
        user.ownerUserId,
        'application.network.route',
        { id: input.id, name: app.name },
        {
          gatewayId: result.egressRoute?.gatewayId ?? null,
          gatewayName: result.egressRoute?.gatewayName ?? null,
          previousGatewayId: app.egressRoute?.gatewayId ?? null
        }
      )
      revalidateApplicationList()
      revalidateApplicationDetail(input.id)
      const updated = await orchestratorAppCatalogClient.getApplication(input.id)
      return sanitizeAndroidApplicationForUser(updated, user)
    },
    { fallbackMessage: 'Could not change the internet route.', logLabel: 'setEgressRouteAction failed' }
  )
