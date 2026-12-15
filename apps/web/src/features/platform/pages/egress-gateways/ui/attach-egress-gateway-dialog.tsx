'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { ActionResultError } from '@/shared/actions/action-result'
import { egressStatePresentation } from '../egress-gateway-text'
import { KeepAttachedField } from './keep-attached-field'
import type { EgressGatewayTranslator } from '../egress-gateway-translator'
import type { EgressGatewaysApi } from '../egress-gateways-api'
import type {
  AttachEgressGatewayInput,
  EgressGateway,
  EgressGatewayAttachPlan,
  EgressGatewayAttachResult
} from '@/shared/contracts/egress-gateways'

export type EgressGatewayAttachMode = 'attach' | 'rebuild'

type Phase = 'routes' | 'restart'

type PlanState =
  { status: 'loading' } | { status: 'failed'; message: string } | { status: 'ready'; plan: EgressGatewayAttachPlan }

/**
 * A request that ended without an answer, such as a timeout. The orchestrator keeps going, so the dialog refreshes
 * the gateway before it allows another try.
 */
type Unsettled = { message: string; refreshing: boolean }

/** Reads the attach plan on mount; `reload` reads it again, and only the latest answer counts. */
const useAttachPlan = (api: Pick<EgressGatewaysApi, 'attachPlan'>, gatewayId: string) => {
  const failureText = useFailureText()
  const [state, setState] = useState<PlanState>({ status: 'loading' })
  const latestRequest = useRef(0)
  const fetchPlan = useCallback(async () => {
    const request = ++latestRequest.current
    const result = await api.attachPlan(gatewayId)
    if (request !== latestRequest.current) return
    setState(
      result.ok
        ? { status: 'ready', plan: result.data }
        : { status: 'failed', message: failureText.message(new ActionResultError(result.error)) }
    )
  }, [api, failureText, gatewayId])
  useEffect(() => {
    void fetchPlan()
  }, [fetchPlan])
  const reload = () => {
    setState({ status: 'loading' })
    void fetchPlan()
  }
  return { state, reload }
}

/** The containers a restart of the VPN container takes down, which Rebroid restarts after it. */
const SharedNetworkContainers = ({ planState, onRetry }: { planState: PlanState; onRetry: () => void }) => {
  const t = useTranslations('platformEgressGateways.attach')
  if (planState.status === 'loading') return <p className='text-sm text-foreground-muted'>{t('sharedLoading')}</p>
  if (planState.status === 'failed')
    return (
      <Notice
        tone='danger'
        title={t('sharedFailed')}
        description={planState.message}
        retry={{ onRetry, variant: 'outline', size: 'sm' }}
      />
    )
  const { plan } = planState
  if (!plan.dependents.length) return <p className='text-sm text-foreground-muted'>{t('sharedNone')}</p>
  const running = plan.dependents.filter(dependent => dependent.running)
  const stopped = plan.dependents.filter(dependent => !dependent.running)
  const intro = running.length
    ? t('sharedRunning', { container: plan.containerName })
    : t('sharedStopped', { container: plan.containerName })
  return (
    <div className='grid gap-2 text-sm'>
      <p>{intro}</p>
      <ul
        aria-label={t('sharedLabel')}
        className='scrollbar-thin grid max-h-48 gap-1 overflow-y-auto rounded-control border border-surface-border/60 p-2'
      >
        {[...running, ...stopped].map(dependent => (
          <li
            key={dependent.id}
            className='flex min-w-0 items-center justify-between gap-3 px-1'
          >
            <span className='truncate font-mono text-xs'>{dependent.name}</span>
            <span className='shrink-0 text-xs text-foreground-muted'>
              {dependent.running ? t('restarts') : t('leftAlone')}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const restartConfirmLabel = (t: EgressGatewayTranslator, mode: EgressGatewayAttachMode) =>
  mode === 'attach' ? t('attach.restartAndAttach') : t('attach.restartAndRebuild')

/** The dialog's title, description and button labels for the mode and phase. */
const attachDialogText = (
  t: EgressGatewayTranslator,
  gateway: EgressGateway,
  mode: EgressGatewayAttachMode,
  phase: Phase
) => {
  const container = gateway.containerName
  const network = gateway.egressNetworkName
  if (phase === 'restart')
    return {
      title: t('attach.restartTitle', { container }),
      description: t('attach.restartDescription', { container, network }),
      confirmLabel: restartConfirmLabel(t, mode),
      pendingLabel: t('attach.restarting')
    }
  if (mode === 'rebuild')
    return {
      title: t('attach.rebuildTitle', { name: gateway.name }),
      description: t('attach.rebuildDescription', { container, count: gateway.deviceCount }),
      confirmLabel: t('actions.rebuildGateway'),
      pendingLabel: t('attach.rebuilding')
    }
  return {
    title: t('attach.attachTitle', { container }),
    description: t('attach.attachDescription', { container, network }),
    confirmLabel: t('attach.attachConfirm'),
    pendingLabel: t('attach.attaching')
  }
}

/** Says why a restart is needed in Rebroid's own words; the orchestrator's refusal can quote Docker. */
const restartReason = (t: EgressGatewayTranslator, gateway: EgressGateway, mode: EgressGatewayAttachMode) =>
  t('attach.restartReason', {
    network: gateway.egressNetworkName,
    container: gateway.containerName,
    action: restartConfirmLabel(t, mode)
  })

const unsettledDescription = (
  t: EgressGatewayTranslator,
  stateLabel: string,
  gateway: EgressGateway,
  mode: EgressGatewayAttachMode,
  unsettled: Unsettled
) => {
  const next = unsettled.refreshing
    ? t('attach.unsettledChecking')
    : t('attach.unsettledNowShows', { name: gateway.name, state: stateLabel })
  const values = { message: unsettled.message, container: gateway.containerName, next }
  return mode === 'attach' ? t('attach.unsettledAttach', values) : t('attach.unsettledRebuild', values)
}

/**
 * Mounted per gateway. Attaches without a restart first; when that does not work it asks again before it restarts
 * the VPN container and the containers that share its network. Keep attached is sent only when it changed, and the
 * orchestrator saves it only once the attach works.
 */
export const AttachEgressGatewayDialog = ({
  gateway,
  mode,
  api,
  onDone,
  onRefresh,
  onDeclined,
  onClosed
}: {
  gateway: EgressGateway
  mode: EgressGatewayAttachMode
  api: Pick<EgressGatewaysApi, 'attachPlan' | 'attach' | 'rebuild'>
  onDone: (result: EgressGatewayAttachResult) => void
  /** Reads the gateway list again, after a request that may have finished without an answer. */
  onRefresh: () => Promise<void>
  /** Closed without the restart it offered, so nothing was attached or saved. */
  onDeclined: (keepAttachedChanged: boolean) => void
  onClosed: () => void
}) => {
  const t = useTranslations('platformEgressGateways')
  const failureText = useFailureText()
  const [open, setOpen] = useState(true)
  const { state: planState, reload: reloadPlan } = useAttachPlan(api, gateway.id)
  const [phase, setPhase] = useState<Phase>('routes')
  const [keepAttached, setKeepAttached] = useState(gateway.keepAttached)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [unsettled, setUnsettled] = useState<Unsettled | null>(null)
  const inFlight = useRef(false)
  const plan = planState.status === 'ready' ? planState.plan : null

  const request = () => {
    const restart = phase === 'restart'
    if (mode === 'rebuild') return api.rebuild(gateway.id, restart ? { allowRestart: true } : {})
    const input: AttachEgressGatewayInput = {}
    if (keepAttached !== gateway.keepAttached) input.keepAttached = keepAttached
    if (restart) input.restart = true
    return api.attach(gateway.id, input)
  }

  const confirm = async () => {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError('')
    setUnsettled(null)
    try {
      const result = await request()
      if (!result.ok) {
        if (result.error.code !== 'upstream_unavailable') {
          setError(failureText.message(new ActionResultError(result.error)))
          return
        }
        const { message } = result.error
        setUnsettled({ message, refreshing: true })
        void onRefresh().finally(() => setUnsettled({ message, refreshing: false }))
        return
      }
      if (result.data.status === 'restart-needed') {
        setPhase('restart')
        // The containers sharing its network may have changed since the dialog opened.
        reloadPlan()
        return
      }
      onDone(result.data.result)
      setOpen(false)
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  const close = () => {
    setOpen(false)
    if (phase === 'restart') onDeclined(mode === 'attach' && keepAttached !== gateway.keepAttached)
  }

  const missingContainer = plan?.containerFound === false
  const waitingForPlan = phase === 'restart' && !plan
  const text = attachDialogText(t, gateway, mode, phase)
  return (
    <ConfirmMutationDialog
      open={open}
      tone='warning'
      title={text.title}
      description={text.description}
      confirmLabel={text.confirmLabel}
      pending={pending}
      pendingLabel={text.pendingLabel}
      confirmDisabled={(mode === 'attach' && missingContainer) || waitingForPlan || Boolean(unsettled?.refreshing)}
      error={error}
      onConfirm={() => void confirm()}
      onOpenChange={next => {
        if (!next) close()
      }}
      onClosed={onClosed}
    >
      {phase === 'restart' ? (
        <>
          <Notice
            tone='warning'
            title={t('attach.restartFailedTitle')}
            description={restartReason(t, gateway, mode)}
          />
          <SharedNetworkContainers
            planState={planState}
            onRetry={reloadPlan}
          />
        </>
      ) : null}
      {phase === 'routes' && planState.status === 'failed' ? (
        <Notice
          tone='warning'
          title={t('attach.checkFailedTitle', { container: gateway.containerName })}
          description={planState.message}
          retry={{ onRetry: reloadPlan, variant: 'outline', size: 'sm' }}
        />
      ) : null}
      {mode === 'rebuild' && plan?.networkProblem ? (
        <Notice
          tone='info'
          title={t('attach.networkRecreatedTitle', { network: plan.egressNetworkName })}
          description={plan.networkProblem}
        />
      ) : null}
      {missingContainer ? (
        <Notice
          tone='warning'
          title={t('attach.noContainerTitle', { container: gateway.containerName })}
          description={t('attach.noContainerDescription')}
        />
      ) : null}
      {unsettled ? (
        <Notice
          tone='warning'
          loading={unsettled.refreshing}
          title={mode === 'attach' ? t('attach.attachFinishingTitle') : t('attach.rebuildFinishingTitle')}
          description={unsettledDescription(
            t,
            egressStatePresentation(t, gateway.state).label,
            gateway,
            mode,
            unsettled
          )}
        />
      ) : null}
      {mode === 'attach' ? (
        <KeepAttachedField
          gateway={gateway}
          checked={keepAttached}
          disabled={pending}
          note={t('attach.keepAttachedNote', { container: gateway.containerName })}
          onCheckedChange={setKeepAttached}
        />
      ) : null}
    </ConfirmMutationDialog>
  )
}

/** What a finished attach or rebuild tells the admin. */
export const attachOutcomeToast = (
  t: EgressGatewayTranslator,
  mode: EgressGatewayAttachMode,
  result: EgressGatewayAttachResult
): { title: string; description: string; variant: 'success' | 'warning' } => {
  const { gateway } = result
  const container = gateway.containerName
  const network = gateway.egressNetworkName
  const next = t('outcome.next')
  const title =
    mode === 'rebuild' ? t('outcome.rebuiltTitle', { name: gateway.name }) : t('outcome.attachedTitle', { container })
  if (result.method === 'restart') {
    const notRestarted = result.notRestarted.map(({ name }) => name)
    const parts = [
      t('outcome.restarted', { container, network }),
      result.restarted.length ? t('outcome.restartedOthers', { names: result.restarted.join(', ') }) : null,
      notRestarted.length
        ? t('outcome.notRestarted', { count: notRestarted.length, names: notRestarted.join(', ') })
        : null,
      next
    ]
    return {
      title,
      description: parts.filter(Boolean).join(' '),
      variant: notRestarted.length ? 'warning' : 'success'
    }
  }
  if (result.method === 'route-split')
    return { title, description: `${t('outcome.routeSplit', { network })} ${next}`, variant: 'success' }
  return {
    title,
    description:
      mode === 'rebuild' ? `${t('outcome.newAdapter')} ${next}` : t('outcome.alreadyAttached', { container, network }),
    variant: 'success'
  }
}
