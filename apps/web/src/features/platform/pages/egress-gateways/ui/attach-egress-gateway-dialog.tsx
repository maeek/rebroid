'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import { egressGatewayStatePresentation } from '@/shared/model/network/egress-gateway-state'
import { KeepAttachedField } from './keep-attached-field'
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
  const [state, setState] = useState<PlanState>({ status: 'loading' })
  const latestRequest = useRef(0)
  const fetchPlan = useCallback(async () => {
    const request = ++latestRequest.current
    const result = await api.attachPlan(gatewayId)
    if (request !== latestRequest.current) return
    setState(result.ok ? { status: 'ready', plan: result.data } : { status: 'failed', message: result.error.message })
  }, [api, gatewayId])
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
  if (planState.status === 'loading')
    return <p className='text-sm text-foreground-muted'>Looking for containers that share its network…</p>
  if (planState.status === 'failed')
    return (
      <Notice
        tone='danger'
        title='Could not list the containers that share its network'
        description={planState.message}
        actions={
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={onRetry}
          >
            Try again
          </Button>
        }
      />
    )
  const { plan } = planState
  if (!plan.dependents.length)
    return <p className='text-sm text-foreground-muted'>No other container shares its network.</p>
  const running = plan.dependents.filter(dependent => dependent.running)
  const stopped = plan.dependents.filter(dependent => !dependent.running)
  const intro = running.length
    ? `These containers share ${plan.containerName}'s network and lose it while it restarts. ` +
      'Rebroid restarts them after it:'
    : `These containers share ${plan.containerName}'s network. They are stopped, so Rebroid leaves them alone:`
  return (
    <div className='grid gap-2 text-sm'>
      <p>{intro}</p>
      <ul
        aria-label='Containers that share its network'
        className='scrollbar-thin grid max-h-48 gap-1 overflow-y-auto rounded-control border border-surface-border/60 p-2'
      >
        {[...running, ...stopped].map(dependent => (
          <li
            key={dependent.id}
            className='flex min-w-0 items-center justify-between gap-3 px-1'
          >
            <span className='truncate font-mono text-xs'>{dependent.name}</span>
            <span className='shrink-0 text-xs text-foreground-muted'>
              {dependent.running ? 'Restarts' : 'Stopped, left alone'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const restartConfirmLabel = (mode: EgressGatewayAttachMode) =>
  mode === 'attach' ? 'Restart and attach' : 'Restart and rebuild'

/** The dialog's title, description and button labels for the mode and phase. */
const attachDialogText = (gateway: EgressGateway, mode: EgressGatewayAttachMode, phase: Phase) => {
  const container = gateway.containerName
  const network = gateway.egressNetworkName
  if (phase === 'restart')
    return {
      title: `Restart ${container} to attach the network?`,
      description:
        `Rebroid stops ${container}, attaches network ${network} and starts it again. ` + 'The VPN drops for a moment.',
      confirmLabel: restartConfirmLabel(mode),
      pendingLabel: 'Restarting…'
    }
  if (mode === 'rebuild')
    return {
      title: `Rebuild ${gateway.name}?`,
      description:
        `Rebroid removes the egress adapter, recreates network ${network} if its settings are wrong, ` +
        `attaches ${container} again and starts a new adapter. Devices on this gateway lose internet for a moment. ` +
        'If the tunnel refuses the network, Rebroid adjusts its routes for a moment instead of restarting anything.',
      confirmLabel: 'Rebuild gateway',
      pendingLabel: 'Rebuilding…'
    }
  return {
    title: `Attach ${container} to its egress network?`,
    description:
      `Rebroid adjusts ${container}'s tunnel routes for a moment so Docker can attach network ${network}, then puts ` +
      'them back. Nothing restarts and the VPN stays connected.',
    confirmLabel: 'Attach network',
    pendingLabel: 'Attaching…'
  }
}

/** Says why a restart is needed in Rebroid's own words; the orchestrator's refusal can quote Docker. */
const restartReason = (gateway: EgressGateway, mode: EgressGatewayAttachMode) =>
  `Docker still refused network ${gateway.egressNetworkName} while ${gateway.containerName}'s VPN tunnel is up. ` +
  `Its tunnel routes are as they were. Choose ${restartConfirmLabel(mode)} ` +
  `to let Rebroid restart ${gateway.containerName}.`

const unsettledDescription = (gateway: EgressGateway, mode: EgressGatewayAttachMode, unsettled: Unsettled) => {
  const work = mode === 'attach' ? 'attaching' : 'rebuilding'
  const next = unsettled.refreshing
    ? 'Checking the gateway…'
    : `${gateway.name} now shows ${egressGatewayStatePresentation(gateway.state).label}. ` +
      'Try again only if it still needs it.'
  return `${unsettled.message} Rebroid may still be ${work} ${gateway.containerName}. ${next}`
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
          setError(result.error.message)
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
  const text = attachDialogText(gateway, mode, phase)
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
            title='Attaching without a restart did not work'
            description={restartReason(gateway, mode)}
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
          title={`Could not check ${gateway.containerName}`}
          description={planState.message}
          actions={
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={reloadPlan}
            >
              Try again
            </Button>
          }
        />
      ) : null}
      {mode === 'rebuild' && plan?.networkProblem ? (
        <Notice
          tone='info'
          title={`Network ${plan.egressNetworkName} is recreated`}
          description={plan.networkProblem}
        />
      ) : null}
      {missingContainer ? (
        <Notice
          tone='warning'
          title={`No container named ${gateway.containerName}`}
          description='Start it, or edit this gateway to choose another container.'
        />
      ) : null}
      {unsettled ? (
        <Notice
          tone='warning'
          loading={unsettled.refreshing}
          title={mode === 'attach' ? 'The attach may still be finishing' : 'The rebuild may still be finishing'}
          description={unsettledDescription(gateway, mode, unsettled)}
        />
      ) : null}
      {mode === 'attach' ? (
        <KeepAttachedField
          gateway={gateway}
          checked={keepAttached}
          disabled={pending}
          note={`Rebroid saves this only once ${gateway.containerName} is attached.`}
          onCheckedChange={setKeepAttached}
        />
      ) : null}
    </ConfirmMutationDialog>
  )
}

const notRestartedText = (result: EgressGatewayAttachResult) => {
  const names = result.notRestarted.map(({ name }) => name)
  if (!names.length) return ''
  const pronoun = names.length === 1 ? 'it' : 'them'
  return ` Could not restart ${names.join(', ')}: restart ${pronoun} yourself.`
}

const restartedText = (result: EgressGatewayAttachResult) =>
  result.restarted.length ? ` Restarted ${result.restarted.join(', ')}.` : ''

/** What a finished attach or rebuild tells the admin. */
export const attachOutcomeToast = (
  mode: EgressGatewayAttachMode,
  result: EgressGatewayAttachResult
): { title: string; description: string; variant: 'success' | 'warning' } => {
  const { gateway } = result
  const next = ' Rebroid is starting the egress adapter; test the gateway once it shows Connected.'
  const title = mode === 'rebuild' ? `${gateway.name} rebuilt` : `${gateway.containerName} attached`
  if (result.method === 'restart') {
    const failed = notRestartedText(result)
    return {
      title,
      description:
        `Rebroid restarted ${gateway.containerName} to attach network ${gateway.egressNetworkName}.` +
        `${restartedText(result)}${failed}${next}`,
      variant: failed ? 'warning' : 'success'
    }
  }
  if (result.method === 'route-split')
    return {
      title,
      description: `Network ${gateway.egressNetworkName} is attached; nothing was restarted.${next}`,
      variant: 'success'
    }
  return {
    title,
    description:
      mode === 'rebuild'
        ? `Rebroid started a new egress adapter.${next}`
        : `${gateway.containerName} was already attached to network ${gateway.egressNetworkName}.`,
    variant: 'success'
  }
}
