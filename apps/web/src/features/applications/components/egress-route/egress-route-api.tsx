'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { setEgressRouteAction } from '@/server/orchestrator/applications/actions/configuration/egress-route-actions'
import {
  createEgressGatewayAction,
  listEgressGatewayCandidatesAction
} from '@/server/orchestrator/egress-gateways/actions'
import { listEgressGatewayOptionsAction } from '@/server/orchestrator/egress-gateways/options-actions'
import type { ActionResult } from '@/shared/actions/action-result'
import type { AndroidApplication } from '@/shared/contracts/application'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'
import type { EgressGatewayCreateApi } from '@/shared/ui/network/add-egress-gateway-dialog'

/** What device route controls ask of the server; e2e fixtures swap in a local fake. */
export type EgressRouteApi = {
  listOptions: () => Promise<ActionResult<EgressGatewayOption[]>>
  setRoute: (deviceId: string, gatewayId: string | null) => Promise<ActionResult<AndroidApplication>>
  /**
   * Adds a gateway from a picker, for people who manage gateways. Without it, pickers link to the Egress gateways
   * page instead.
   */
  addGateway?: EgressGatewayCreateApi
}

const egressRouteServerApi: EgressRouteApi = {
  listOptions: listEgressGatewayOptionsAction,
  setRoute: setEgressRouteAction,
  addGateway: { candidates: listEgressGatewayCandidatesAction, create: createEgressGatewayAction }
}

const EgressRouteApiContext = createContext<EgressRouteApi>(egressRouteServerApi)

export const EgressRouteApiProvider = EgressRouteApiContext.Provider

export const useEgressRouteApi = () => useContext(EgressRouteApiContext)

export type EgressGatewayOptions = {
  options: EgressGatewayOption[]
  loading: boolean
  error?: string
  retry: () => void
}

/** The gateways a person may route a device through, read once the picker is shown. */
export const useEgressGatewayOptions = (enabled: boolean): EgressGatewayOptions => {
  const t = useTranslations('applications.components.egressRoute')
  const loadFailed = t('loadFailed')
  const api = useEgressRouteApi()
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ attempt: number; options: EgressGatewayOption[]; error?: string }>()

  useEffect(() => {
    if (!enabled) return
    let active = true
    void api
      .listOptions()
      .catch(() => null)
      .then(response => {
        if (!active) return
        if (response?.ok) setResult({ attempt, options: response.data })
        else
          setResult({
            attempt,
            options: [],
            error: response?.error.message ?? loadFailed
          })
      })
    return () => {
      active = false
    }
  }, [api, attempt, enabled, loadFailed])

  const current = result?.attempt === attempt ? result : undefined
  return {
    options: current?.options ?? result?.options ?? [],
    loading: enabled && !current,
    error: current?.error,
    retry: () => setAttempt(count => count + 1)
  }
}
