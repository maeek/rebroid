'use client'

import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { IconShield, IconShieldCheck, IconShieldExclamation, IconShieldX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { AppNetworkPolicyEditorSection } from '@/features/applications/components/app-network-policy-editor-section'
import { useEgressRouteApi } from '@/features/applications/components/egress-route/egress-route-api'
import {
  EgressRouteDownNotice,
  EgressRouteSection
} from '@/features/applications/components/egress-route/egress-route-section'
import {
  outboundDestinationEntries,
  parseOutboundDestinations
} from '@/features/applications/components/outbound-destinations'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { appOutboundAccessMode } from '@/features/applications/domain/app-outbound-access'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import {
  applyNetworkPolicyAction,
  updateNetworkPolicyAction
} from '@/server/orchestrator/applications/actions/configuration/network-policy-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { reachesOnlyLocalAddresses } from '@/shared/model/network/egress-route'
import {
  outboundAccessPolicy,
  outboundEnforcement,
  type OutboundAccessMode
} from '@/shared/model/network/outbound-policy'
import { useEgressGatewayOptions } from '@/shared/ui/network/egress-gateway-api'
import { SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { AndroidApplication, UpdateNetworkPolicyInput } from '@/shared/contracts/application'

const sameDestinations = (left: string[], right: string[]) =>
  left.length === right.length && left.every((cidr, index) => cidr === right[index])

const enforcementForApp = (app: AppDefinition) =>
  outboundEnforcement(app.status, { enabled: app.networkPolicyEnabled, result: app.networkPolicyResult })

const savedGatewayId = (app: AppDefinition) => app.egressRoute?.gatewayId ?? null

type Failure = {
  title?: string
  message: string
  requestId?: string
  saved?: boolean
  recovery?: { requestId?: string }
}

type NetworkTranslator = ReturnType<typeof useTranslations<'applications.manage.network'>>

const failureTitle = (t: NetworkTranslator, failure: Failure) => {
  if (failure.title) return failure.title
  return failure.saved ? t('savedCheckEnforcement') : t('updateFailed')
}

/** One save: a network access change, an internet route change, or neither to retry enforcement. */
type SaveRequest = { policy?: UpdateNetworkPolicyInput; route?: string | null }

export const AppManageNetworkPolicySettings = ({
  app,
  onUpdated,
  canUseInternet,
  egressRoute
}: {
  app: AppDefinition
  onUpdated: (app: AppDefinition) => void
  canUseInternet: boolean
  /** Shows the Internet route section while the Egress gateways feature is on; `editable` needs permission. */
  egressRoute?: { editable: boolean; canManageGateways?: boolean }
}) => {
  const t = useTranslations('applications.manage.network')
  const tDestinations = useTranslations('applications.components.outboundDestinations')
  const [accessDraft, setAccessDraft] = useState<OutboundAccessMode>()
  const [destinationDraft, setDestinationDraft] = useState<string>()
  const [destinationsError, setDestinationsError] = useState<string>()
  const [routeDraft, setRouteDraft] = useState<string | null>()
  const [routeError, setRouteError] = useState<string>()
  const [failure, setFailure] = useState<Failure>()
  const [pending, setPending] = useState<'save' | 'retry'>()
  const routeApi = useEgressRouteApi()
  const routeEditable = egressRoute?.editable === true
  const gateways = useEgressGatewayOptions(routeEditable)
  const submitting = useRef(false)
  const formRef = useRef<HTMLFormElement>(null)
  const savedMode = appOutboundAccessMode(app)
  const mode = accessDraft ?? savedMode
  const savedDestinations = app.networkPolicyAllowCidrs.join('\n')
  const destinations = destinationDraft ?? savedDestinations
  const savedRoute = savedGatewayId(app)
  const route = routeDraft === undefined ? savedRoute : routeDraft
  const routeChanged = routeEditable && route !== savedRoute
  const saveFeedback = useSaveFeedback(`${mode}:${destinations}:${route ?? ''}`)
  const destinationsChanged = mode !== 'unrestricted' && destinations !== savedDestinations
  const dirty = mode !== savedMode || destinationsChanged || routeChanged
  const enforcement = enforcementForApp(app)
  const canRetry = enforcement.tone === 'danger' || enforcement.tone === 'warning'

  const resetPolicyDraft = () => {
    setAccessDraft(undefined)
    setDestinationDraft(undefined)
    setDestinationsError(undefined)
  }

  const resetDraft = () => {
    resetPolicyDraft()
    setRouteDraft(undefined)
    setRouteError(undefined)
  }

  /** Sends the route change; on failure keeps the draft and says why. Returns the updated device. */
  const saveRoute = async (gatewayId: string | null, policySaved: boolean) => {
    const result = await routeApi.setRoute(app.id, gatewayId).catch(() => null)
    if (result?.ok) {
      const next = mapAndroidApplicationToAppDefinition(result.data)
      onUpdated(next)
      setRouteDraft(undefined)
      return { next, requestId: result.requestId }
    }
    setFailure({
      title: policySaved ? t('routeFailedAfterPolicy') : t('routeFailed'),
      message: result?.error.message ?? t('routeFailedRetry'),
      requestId: result?.error.requestId
    })
    setRouteError(result?.error.fieldErrors?.gatewayId?.join(' '))
    if (result?.error.fieldErrors?.gatewayId) gateways.retry()
    return null
  }

  const submit = async ({ policy, route: nextRoute }: SaveRequest = {}) => {
    if (submitting.current) return
    const saving = policy !== undefined || nextRoute !== undefined
    saveFeedback.resetSaveFeedback()
    submitting.current = true
    setPending(saving ? 'save' : 'retry')
    setFailure(undefined)
    try {
      let next: AppDefinition | undefined
      let requestId: string | undefined
      if (policy || !saving) {
        const result = policy ? await updateNetworkPolicyAction(app.id, policy) : await applyNetworkPolicyAction(app.id)
        next = mapAndroidApplicationToAppDefinition(unwrapActionResult(result))
        requestId = result.requestId
        onUpdated(next)
        if (policy) resetPolicyDraft()
      }
      if (nextRoute !== undefined) {
        const routed = await saveRoute(nextRoute, Boolean(policy))
        if (!routed) return
        next = routed.next
        requestId = routed.requestId
      }
      if (!next) return
      const state = enforcementForApp(next)
      if (state.tone === 'danger' || state.tone === 'warning') {
        setFailure({ message: state.description, requestId, saved: saving })
      } else {
        if (saving)
          saveFeedback.confirmSaved(
            `${appOutboundAccessMode(next)}:${next.networkPolicyAllowCidrs.join('\n')}:${savedGatewayId(next) ?? ''}`
          )
        else toast({ title: t('refreshed'), description: state.description, variant: 'success' })
      }
    } catch (error) {
      const input = policy
      const details = error instanceof ActionResultError ? error.failure : undefined
      let saved = false
      let recovery: { requestId?: string } | undefined
      // The orchestrator can persist the draft before live enforcement fails.
      if (!details || ['upstream_error', 'upstream_unavailable', 'internal'].includes(details.code)) {
        try {
          const current = await getBff<AndroidApplication>(`/api/bff/devices/${encodeURIComponent(app.id)}`)
          const next = mapAndroidApplicationToAppDefinition(current)
          onUpdated(next)
          saved = Boolean(
            input &&
            (input.networkPolicyEnabled === undefined || input.networkPolicyEnabled === next.networkPolicyEnabled) &&
            (input.networkPolicyAllowInternet === undefined ||
              input.networkPolicyAllowInternet === next.networkPolicyAllowInternet) &&
            (input.networkPolicyAllowCidrs === undefined ||
              sameDestinations(input.networkPolicyAllowCidrs, next.networkPolicyAllowCidrs))
          )
          if (saved) resetPolicyDraft()
        } catch (readError) {
          recovery = { requestId: readError instanceof ActionResultError ? readError.failure.requestId : undefined }
        }
      }
      setFailure({
        message: details?.message ?? t('requestFailed'),
        requestId: details?.requestId,
        saved,
        recovery
      })
      setDestinationsError(details?.fieldErrors?.networkPolicyAllowCidrs?.join(' '))
    } finally {
      submitting.current = false
      setPending(undefined)
    }
  }

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!dirty || submitting.current) return
    const input: UpdateNetworkPolicyInput = {}
    if (mode !== savedMode) {
      const policy = outboundAccessPolicy(mode)
      if (policy.networkPolicyEnabled !== app.networkPolicyEnabled)
        input.networkPolicyEnabled = policy.networkPolicyEnabled
      // Unrestricted leaves the internet flag alone: it only applies while the policy is enforced.
      if (mode !== 'unrestricted' && policy.networkPolicyAllowInternet !== app.networkPolicyAllowInternet) {
        input.networkPolicyAllowInternet = policy.networkPolicyAllowInternet
      }
    }
    if (destinationsChanged) {
      const parsed = parseOutboundDestinations(destinations, canUseInternet, tDestinations)
      setDestinationsError(parsed.error)
      if (!parsed.cidrs) return
      if (!sameDestinations(parsed.cidrs, app.networkPolicyAllowCidrs)) input.networkPolicyAllowCidrs = parsed.cidrs
    }
    if (routeChanged && route === '') {
      setRouteError(t('chooseGateway'))
      return
    }
    const policy = Object.keys(input).length > 0 ? input : undefined
    if (policy || routeChanged) void submit({ policy, route: routeChanged ? route : undefined })
    else resetDraft()
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSave}
    >
      <NetworkPolicyLayout
        enforcement={enforcement}
        actions={
          canRetry && !dirty ? (
            <MutationButton
              type='button'
              variant='outline'
              size='sm'
              pending={pending === 'retry'}
              pendingLabel={t('retrying')}
              disabled={Boolean(pending)}
              onClick={() => void submit()}
            >
              {t('retry')}
            </MutationButton>
          ) : undefined
        }
        feedback={
          <>
            {egressRoute ? (
              <EgressRouteDownNotice
                route={app.egressRoute}
                canChange={routeEditable}
              />
            ) : null}
            {failure ? (
              <Notice
                tone='danger'
                title={failureTitle(t, failure)}
                description={failure.message}
              >
                {failure.requestId ? (
                  <p className='text-xs text-foreground-muted'>{t('requestId', { id: failure.requestId })}</p>
                ) : null}
                {failure.recovery ? (
                  <p className='text-sm'>
                    {t('verifyFailed')}
                    {failure.recovery.requestId ? ` ${t('requestId', { id: failure.recovery.requestId })}` : null}
                  </p>
                ) : null}
              </Notice>
            ) : null}
          </>
        }
      >
        <AppNetworkPolicyEditorSection
          mode={mode}
          onModeChange={next => setAccessDraft(next === savedMode ? undefined : next)}
          destinations={destinations}
          onDestinationsChange={text => {
            setDestinationDraft(text === savedDestinations ? undefined : text)
            setDestinationsError(undefined)
          }}
          destinationsError={destinationsError}
          disabled={Boolean(pending)}
          canUseInternet={canUseInternet}
        />
        {egressRoute ? (
          <EgressRouteSection
            route={app.egressRoute}
            value={route}
            onChange={next => {
              setRouteDraft(next === savedRoute ? undefined : next)
              setRouteError(undefined)
            }}
            editable={routeEditable}
            gateways={gateways}
            disabled={Boolean(pending)}
            changed={routeChanged}
            canManageGateways={egressRoute.canManageGateways}
            onlyLocalDestinations={
              mode === 'approved' && reachesOnlyLocalAddresses(outboundDestinationEntries(destinations))
            }
            error={routeError}
          />
        ) : null}
      </NetworkPolicyLayout>
      <UnsavedChangesBar
        changeCount={Number(mode !== savedMode) + Number(destinationsChanged) + Number(routeChanged)}
        note={app.status === 'running' ? t('appliesRunning') : undefined}
        saving={pending === 'save'}
        saved={saveFeedback.saved}
        disabled={pending === 'retry'}
        onSave={() => formRef.current?.requestSubmit()}
        onDiscard={() => {
          resetDraft()
          setFailure(undefined)
        }}
      />
      <UnsavedChangesGuard
        dirty={dirty}
        onDiscard={resetDraft}
      />
    </form>
  )
}

const enforcementIcons = {
  success: IconShieldCheck,
  warning: IconShieldExclamation,
  danger: IconShieldX,
  neutral: IconShield
} as const

const enforcementGlyphClassNames = {
  success: 'bg-success/14 text-success',
  warning: 'bg-warning/14 text-warning',
  danger: 'bg-danger/14 text-danger',
  neutral: 'bg-surface-band text-foreground-muted'
} as const

const FirewallEnforcementSection = ({
  state,
  actions
}: {
  state?: ReturnType<typeof outboundEnforcement>
  actions?: ReactNode
}) => {
  const t = useTranslations('applications.manage.network')
  const Icon = state ? enforcementIcons[state.tone] : IconShield
  return (
    <SettingsSection title={t('enforcementTitle')}>
      <SettingsItem
        title={
          <span className='flex min-w-0 items-center gap-3'>
            <span
              aria-hidden='true'
              className={cn(
                'grid size-9 shrink-0 place-items-center rounded-control [&_svg]:size-[1.125rem]',
                state ? enforcementGlyphClassNames[state.tone] : 'bg-surface-band'
              )}
            >
              <Icon />
            </span>
            <span className='grid min-w-0 gap-0.5'>
              {state ? (
                <>
                  <span>{state.label}</span>
                  <span className='text-xs leading-relaxed font-normal text-foreground-muted touch:text-sm/5'>
                    {state.description}
                  </span>
                </>
              ) : (
                <>
                  <Skeleton className='h-4 w-24' />
                  <Skeleton className='h-3 w-64 max-w-full' />
                </>
              )}
            </span>
          </span>
        }
      >
        {actions}
      </SettingsItem>
    </SettingsSection>
  )
}

const NetworkPolicyLayout = ({
  enforcement,
  actions,
  feedback,
  children
}: {
  enforcement?: ReturnType<typeof enforcementForApp>
  actions?: ReactNode
  feedback?: ReactNode
  children: ReactNode
}) => (
  <SettingsSections>
    <FirewallEnforcementSection
      state={enforcement}
      actions={actions}
    />
    {feedback}
    {children}
  </SettingsSections>
)

const noop = () => undefined

export const AppNetworkPolicySettingsLoading = () => (
  <NetworkPolicyLayout>
    <AppNetworkPolicyEditorSection
      onModeChange={noop}
      destinations=''
      onDestinationsChange={noop}
      canUseInternet={false}
      disabled
    />
  </NetworkPolicyLayout>
)
