'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { setEgressRouteAction } from '@/server/orchestrator/applications/actions/configuration/egress-route-actions'
import {
  EgressGatewayApiProvider,
  egressGatewayServerApi,
  type EgressGatewayApi
} from '@/shared/ui/network/egress-gateway-api'
import type { ActionResult } from '@/shared/actions/action-result'
import type { AndroidApplication } from '@/shared/contracts/application'

/** What device route controls ask of the server; e2e fixtures swap in a local fake. */
export type EgressRouteApi = EgressGatewayApi & {
  setRoute: (deviceId: string, gatewayId: string | null) => Promise<ActionResult<AndroidApplication>>
}

const EgressRouteApiContext = createContext<EgressRouteApi>({
  ...egressGatewayServerApi,
  setRoute: setEgressRouteAction
})

/** Also answers the shared gateway pickers below it. */
export const EgressRouteApiProvider = ({ value, children }: { value: EgressRouteApi; children: ReactNode }) => (
  <EgressGatewayApiProvider value={value}>
    <EgressRouteApiContext.Provider value={value}>{children}</EgressRouteApiContext.Provider>
  </EgressGatewayApiProvider>
)

export const useEgressRouteApi = () => useContext(EgressRouteApiContext)
