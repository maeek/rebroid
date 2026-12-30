'use client'

import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { IconShield, IconShieldCheck, IconShieldExclamation, IconShieldX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { AppNetworkPolicyEditorSection } from '@/features/applications/components/app-network-policy-editor-section'
import {
  EgressRouteDownNotice,
  EgressRouteSection
} from '@/features/applications/components/egress-route/egress-route-section'
import {
  outboundDestinationEntries,
  parseOutboundDestinations
} from '@/features/applications/components/outbound-destinations'
import { appOutboundAccessMode } from '@/features/applications/domain/app-outbound-access'
import { useEgressGatewayOptions } from '@/hooks/use-egress-gateways'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { cn } from '@/lib/utils'
import { reachesOnlyLocalAddresses } from '@/shared/model/network/egress-route'
import { SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { networkFormKey, networkPolicyUpdate, savedGatewayId, savedNetworkFormKey } from './network-policy-draft'
import { enforcementForApp, needsEnforcementRetry, useNetworkPolicySave } from './use-network-policy-save'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { OutboundAccessMode } from '@/shared/model/network/outbound-policy'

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
  const routeEditable = egressRoute?.editable === true
  const gateways = useEgressGatewayOptions(routeEditable)
  const formRef = useRef<HTMLFormElement>(null)
  const savedMode = appOutboundAccessMode(app)
  const mode = accessDraft ?? savedMode
  const savedDestinations = app.networkPolicyAllowCidrs.join('\n')
  const destinations = destinationDraft ?? savedDestinations
  const savedRoute = savedGatewayId(app)
  const route = routeDraft === undefined ? savedRoute : routeDraft
  const routeChanged = routeEditable && route !== savedRoute
  const saveFeedback = useSaveFeedback(networkFormKey(mode, destinations, route))
  const destinationsChanged = mode !== 'unrestricted' && destinations !== savedDestinations
  const dirty = mode !== savedMode || destinationsChanged || routeChanged
  const enforcement = enforcementForApp(app)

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

  const { pending, submit, isSubmitting } = useNetworkPolicySave({
    app,
    onUpdated,
    onPolicySaved: resetPolicyDraft,
    onRouteSaved: () => setRouteDraft(undefined),
    onSaved: saved => saveFeedback.confirmSaved(savedNetworkFormKey(saved)),
    onDestinationsRefused: setDestinationsError,
    onRouteRefused: error => {
      setRouteError(error)
      if (error !== undefined) gateways.retry()
    }
  })
  const start = (request?: Parameters<typeof submit>[0]) => {
    saveFeedback.resetSaveFeedback()
    void submit(request)
  }

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!dirty || isSubmitting()) return
    let cidrs: string[] | undefined
    if (destinationsChanged) {
      const parsed = parseOutboundDestinations(destinations, canUseInternet, tDestinations)
      setDestinationsError(parsed.error)
      if (!parsed.cidrs) return
      cidrs = parsed.cidrs
    }
    if (routeChanged && route === '') {
      setRouteError(t('chooseGateway'))
      return
    }
    const policy = networkPolicyUpdate(app, mode, cidrs)
    if (policy || routeChanged) start({ policy, route: routeChanged ? route : undefined })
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
          needsEnforcementRetry(enforcement) && !dirty ? (
            <MutationButton
              type='button'
              variant='outline'
              size='sm'
              pending={pending === 'retry'}
              pendingLabel={t('retrying')}
              disabled={Boolean(pending)}
              onClick={() => start()}
            >
              {t('retry')}
            </MutationButton>
          ) : undefined
        }
        notice={
          egressRoute ? (
            <EgressRouteDownNotice
              route={app.egressRoute}
              canChange={routeEditable}
            />
          ) : null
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
      <UnsavedChanges
        changeCount={Number(mode !== savedMode) + Number(destinationsChanged) + Number(routeChanged)}
        note={app.status === 'running' ? t('appliesRunning') : undefined}
        saving={pending === 'save'}
        saved={saveFeedback.saved}
        disabled={pending === 'retry'}
        onSave={() => formRef.current?.requestSubmit()}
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
  state?: ReturnType<typeof enforcementForApp>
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
  notice,
  children
}: {
  enforcement?: ReturnType<typeof enforcementForApp>
  actions?: ReactNode
  /** What is wrong for the whole page, above its sections. */
  notice?: ReactNode
  children: ReactNode
}) => (
  <SettingsSections>
    {notice}
    <FirewallEnforcementSection
      state={enforcement}
      actions={actions}
    />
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
