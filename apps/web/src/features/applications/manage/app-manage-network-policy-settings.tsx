'use client'

import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { IconShield, IconShieldCheck, IconShieldExclamation, IconShieldX } from '@tabler/icons-react'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { AppNetworkPolicyEditorSection } from '@/features/applications/components/app-network-policy-editor-section'
import { parseOutboundDestinations } from '@/features/applications/components/outbound-destinations'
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
import {
  outboundAccessPolicy,
  outboundEnforcement,
  type OutboundAccessMode
} from '@/shared/model/network/outbound-policy'
import { SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { AndroidApplication, UpdateNetworkPolicyInput } from '@/shared/contracts/application'

const sameDestinations = (left: string[], right: string[]) =>
  left.length === right.length && left.every((cidr, index) => cidr === right[index])

const enforcementForApp = (app: AppDefinition) =>
  outboundEnforcement(app.status, { enabled: app.networkPolicyEnabled, result: app.networkPolicyResult })

export const AppManageNetworkPolicySettings = ({
  app,
  onUpdated,
  canUseInternet
}: {
  app: AppDefinition
  onUpdated: (app: AppDefinition) => void
  canUseInternet: boolean
}) => {
  const [accessDraft, setAccessDraft] = useState<OutboundAccessMode>()
  const [destinationDraft, setDestinationDraft] = useState<string>()
  const [destinationsError, setDestinationsError] = useState<string>()
  const [failure, setFailure] = useState<{
    message: string
    requestId?: string
    saved?: boolean
    recovery?: { requestId?: string }
  }>()
  const [pending, setPending] = useState<'save' | 'retry'>()
  const submitting = useRef(false)
  const formRef = useRef<HTMLFormElement>(null)
  const savedMode = appOutboundAccessMode(app)
  const mode = accessDraft ?? savedMode
  const savedDestinations = app.networkPolicyAllowCidrs.join('\n')
  const destinations = destinationDraft ?? savedDestinations
  const saveFeedback = useSaveFeedback(`${mode}:${destinations}`)
  const destinationsChanged = mode !== 'unrestricted' && destinations !== savedDestinations
  const dirty = mode !== savedMode || destinationsChanged
  const enforcement = enforcementForApp(app)
  const canRetry = enforcement.tone === 'danger' || enforcement.tone === 'warning'

  const resetDraft = () => {
    setAccessDraft(undefined)
    setDestinationDraft(undefined)
    setDestinationsError(undefined)
  }

  const submit = async (input?: UpdateNetworkPolicyInput) => {
    if (submitting.current) return
    saveFeedback.resetSaveFeedback()
    submitting.current = true
    setPending(input ? 'save' : 'retry')
    setFailure(undefined)
    try {
      const result = input ? await updateNetworkPolicyAction(app.id, input) : await applyNetworkPolicyAction(app.id)
      const next = mapAndroidApplicationToAppDefinition(unwrapActionResult(result))
      onUpdated(next)
      if (input) resetDraft()
      const state = enforcementForApp(next)
      if (state.tone === 'danger' || state.tone === 'warning') {
        setFailure({ message: state.description, requestId: result.requestId, saved: Boolean(input) })
      } else {
        if (input)
          saveFeedback.confirmSaved(`${appOutboundAccessMode(next)}:${next.networkPolicyAllowCidrs.join('\n')}`)
        else toast({ title: 'Firewall rules refreshed', description: state.description, variant: 'success' })
      }
    } catch (error) {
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
          if (saved) resetDraft()
        } catch (readError) {
          recovery = { requestId: readError instanceof ActionResultError ? readError.failure.requestId : undefined }
        }
      }
      setFailure({
        message: details?.message ?? 'The request could not be completed. Try again.',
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
      const parsed = parseOutboundDestinations(destinations, canUseInternet)
      setDestinationsError(parsed.error)
      if (!parsed.cidrs) return
      if (!sameDestinations(parsed.cidrs, app.networkPolicyAllowCidrs)) input.networkPolicyAllowCidrs = parsed.cidrs
    }
    if (Object.keys(input).length > 0) void submit(input)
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
              pendingLabel='Retrying…'
              disabled={Boolean(pending)}
              onClick={() => void submit()}
            >
              Retry enforcement
            </MutationButton>
          ) : undefined
        }
        feedback={
          failure ? (
            <Notice
              tone='danger'
              title={failure.saved ? 'Settings saved. Check firewall enforcement.' : 'Could not update network access'}
              description={failure.message}
            >
              {failure.requestId ? (
                <p className='text-xs text-foreground-muted'>Request ID {failure.requestId}</p>
              ) : null}
              {failure.recovery ? (
                <p className='text-sm'>
                  Could not verify the saved policy.
                  {failure.recovery.requestId ? ` Request ID ${failure.recovery.requestId}` : null}
                </p>
              ) : null}
            </Notice>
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
      </NetworkPolicyLayout>
      <UnsavedChangesBar
        changeCount={Number(mode !== savedMode) + Number(destinationsChanged)}
        note={app.status === 'running' ? 'Applies to the running device' : undefined}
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
  const Icon = state ? enforcementIcons[state.tone] : IconShield
  return (
    <SettingsSection title='Firewall enforcement'>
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
