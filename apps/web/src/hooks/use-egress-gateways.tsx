'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import {
  createEgressGatewayAction,
  listEgressGatewayCandidatesAction
} from '@/server/orchestrator/egress-gateways/actions'
import { listEgressGatewayOptionsAction } from '@/server/orchestrator/egress-gateways/options-actions'
import type { ActionResult } from '@/shared/actions/action-result'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'
import type { EgressGatewayCreateApi } from '@/shared/ui/network/add-egress-gateway-dialog'

/** What gateway pickers ask of the server; e2e fixtures swap in a local fake. */
export type EgressGatewayApi = {
  listOptions: () => Promise<ActionResult<EgressGatewayOption[]>>
  /**
   * Adds a gateway from a picker, for people who manage gateways. Without it, pickers link to the Egress gateways
   * page instead.
   */
  addGateway?: EgressGatewayCreateApi
}

export const egressGatewayServerApi: EgressGatewayApi = {
  listOptions: listEgressGatewayOptionsAction,
  addGateway: { candidates: listEgressGatewayCandidatesAction, create: createEgressGatewayAction }
}

const EgressGatewayApiContext = createContext<EgressGatewayApi>(egressGatewayServerApi)

export const EgressGatewayApiProvider = EgressGatewayApiContext.Provider

export const useEgressGatewayApi = () => useContext(EgressGatewayApiContext)

export type EgressGatewayOptions = {
  options: EgressGatewayOption[]
  loading: boolean
  error?: string
  retry: () => void
}

/** The gateways a person may route a machine through, read once the picker is shown. */
export const useEgressGatewayOptions = (enabled: boolean): EgressGatewayOptions => {
  const t = useTranslations('sharedUi.egressRoute')
  const loadFailed = t('loadFailed')
  const api = useEgressGatewayApi()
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
