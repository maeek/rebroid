import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useEgressRouteApi } from '@/features/applications/components/egress-route/egress-route-api'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  applyNetworkPolicyAction,
  updateNetworkPolicyAction
} from '@/server/orchestrator/applications/actions/configuration/network-policy-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { outboundEnforcement } from '@/shared/model/network/outbound-policy'
import { hasNetworkPolicy } from './network-policy-draft'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { AndroidApplication, UpdateNetworkPolicyInput } from '@/shared/contracts/application'

export const enforcementForApp = (app: AppDefinition) =>
  outboundEnforcement(app.status, { enabled: app.networkPolicyEnabled, result: app.networkPolicyResult })

export const needsEnforcementRetry = ({ tone }: ReturnType<typeof enforcementForApp>) =>
  tone === 'danger' || tone === 'warning'

type Failure = {
  title?: string
  message: string
  requestId?: string
  saved?: boolean
  recovery?: { requestId?: string }
}

type Saved = { app: AppDefinition; requestId?: string }

/** One save: a network access change, an internet route change, or neither to retry enforcement. */
type SaveRequest = { policy?: UpdateNetworkPolicyInput; route?: string | null }

// The orchestrator can persist the draft before live enforcement fails.
const mayBeSaved = ({ code }: { code: string }) => ['upstream_error', 'upstream_unavailable', 'internal'].includes(code)

/**
 * Saves the network settings of a device: the policy first, then the route. Each part that is saved is reported on its
 * own, so its draft can go while the rest of a failed save stays to be corrected.
 */
export const useNetworkPolicySave = ({
  app,
  onUpdated,
  onPolicySaved,
  onRouteSaved,
  onSaved,
  onDestinationsRefused,
  onRouteRefused
}: {
  app: AppDefinition
  onUpdated: (app: AppDefinition) => void
  onPolicySaved: () => void
  onRouteSaved: () => void
  /** Everything is saved and enforced. */
  onSaved: (app: AppDefinition) => void
  onDestinationsRefused: (error: string | undefined) => void
  onRouteRefused: (error: string | undefined) => void
}) => {
  const t = useTranslations('applications.manage.network')
  const routeApi = useEgressRouteApi()
  const [pending, setPending] = useState<'save' | 'retry'>()
  const submitting = useRef(false)

  const showFailure = ({ title, message, requestId, saved, recovery }: Failure) =>
    toast({
      title: title || (saved ? t('savedCheckEnforcement') : t('updateFailed')),
      description: message,
      detail:
        recovery &&
        [t('verifyFailed'), ...(recovery.requestId ? [t('requestId', { id: recovery.requestId })] : [])].join(' '),
      requestId,
      // Saved, but not enforced yet.
      variant: saved ? 'warning' : 'danger'
    })

  /** Changes the policy, or applies the saved one again. */
  const savePolicy = async (policy: UpdateNetworkPolicyInput | undefined): Promise<Saved> => {
    const result = policy ? await updateNetworkPolicyAction(app.id, policy) : await applyNetworkPolicyAction(app.id)
    const next = mapAndroidApplicationToAppDefinition(unwrapActionResult(result))
    onUpdated(next)
    if (policy) onPolicySaved()
    return { app: next, requestId: result.requestId }
  }

  /** Sends the route change; on failure keeps the draft and says why. */
  const saveRoute = async (gatewayId: string | null, policySaved: boolean): Promise<Saved | null> => {
    const result = await routeApi.setRoute(app.id, gatewayId).catch(() => null)
    if (result?.ok) {
      const next = mapAndroidApplicationToAppDefinition(result.data)
      onUpdated(next)
      onRouteSaved()
      return { app: next, requestId: result.requestId }
    }
    showFailure({
      title: policySaved ? t('routeFailedAfterPolicy') : t('routeFailed'),
      message: result?.error.message ?? t('routeFailedRetry'),
      requestId: result?.error.requestId
    })
    onRouteRefused(result?.error.fieldErrors?.gatewayId?.join(' '))
    return null
  }

  /** Reads the device again to learn whether a policy whose save failed was kept. */
  const recover = async (
    policy: UpdateNetworkPolicyInput | undefined
  ): Promise<Pick<Failure, 'saved' | 'recovery'>> => {
    try {
      const current = await getBff<AndroidApplication>(`/api/bff/devices/${encodeURIComponent(app.id)}`)
      const next = mapAndroidApplicationToAppDefinition(current)
      onUpdated(next)
      const saved = policy !== undefined && hasNetworkPolicy(next, policy)
      if (saved) onPolicySaved()
      return { saved }
    } catch (error) {
      return { recovery: { requestId: error instanceof ActionResultError ? error.failure.requestId : undefined } }
    }
  }

  const finish = ({ app: next, requestId }: Saved, saving: boolean) => {
    const state = enforcementForApp(next)
    if (needsEnforcementRetry(state)) showFailure({ message: state.description, requestId, saved: saving })
    else if (saving) onSaved(next)
    else toast({ title: t('refreshed'), description: state.description, variant: 'success' })
  }

  const submit = async ({ policy, route }: SaveRequest = {}) => {
    if (submitting.current) return
    const saving = policy !== undefined || route !== undefined
    submitting.current = true
    setPending(saving ? 'save' : 'retry')
    try {
      let saved = policy || !saving ? await savePolicy(policy) : null
      if (route !== undefined) saved = await saveRoute(route, Boolean(policy))
      if (saved) finish(saved, saving)
    } catch (error) {
      const details = error instanceof ActionResultError ? error.failure : undefined
      const outcome = !details || mayBeSaved(details) ? await recover(policy) : {}
      showFailure({ message: details?.message ?? t('requestFailed'), requestId: details?.requestId, ...outcome })
      onDestinationsRefused(details?.fieldErrors?.networkPolicyAllowCidrs?.join(' '))
    } finally {
      submitting.current = false
      setPending(undefined)
    }
  }

  return { pending, submit, isSubmitting: () => submitting.current }
}
