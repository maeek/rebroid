'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { hasPermission } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../current-user'
import { loadFeatureFlags } from '../features'
import { orchestratorEgressGatewaysClient } from './client'
import type { ActionResult } from '@/shared/actions/action-result'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'

/**
 * The gateways a device can be routed through, for pickers. Only names and states: the containers, exit IPs and
 * device counts stay on the administrators' Egress gateways page.
 */
export const listEgressGatewayOptionsAction = async (): Promise<ActionResult<EgressGatewayOption[]>> =>
  runSafeAction(
    async () => {
      const user = await getCurrentUserContext()
      if (!user.isPlatformAdmin && !hasPermission(user.permissions, 'applications:use-egress-gateways')) {
        throw new PublicActionError('You do not have permission to use egress gateways.', {
          code: 'forbidden',
          status: 403
        })
      }
      if (!isFeatureEffective(await loadFeatureFlags(), 'feature.egress-gateways')) return []
      const { gateways } = await orchestratorEgressGatewaysClient.list()
      return gateways.map(({ id, name, state }) => ({ id, name, state }))
    },
    { fallbackMessage: 'Could not load egress gateways.', logLabel: 'listEgressGatewayOptionsAction failed' }
  )
