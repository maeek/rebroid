'use client'

import { useEffect, useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import type { EgressGatewaysApi } from '../egress-gateways-api'
import type {
  EgressGateway,
  EgressGatewayAttachPlan,
  EgressGatewayAttachResult
} from '@/shared/contracts/egress-gateways'

export type EgressGatewayAttachMode = 'attach' | 'rebuild'

type Phase = { kind: 'routes' } | { kind: 'restart'; reason: string }

/** The containers a restart of the VPN container takes down, which Rebroid restarts after it. */
const SharedNetworkContainers = ({ plan }: { plan: EgressGatewayAttachPlan | null }) => {
  if (!plan) return <p className='text-sm text-foreground-muted'>Looking for containers that share its network…</p>
  if (!plan.dependents.length)
    return <p className='text-sm text-foreground-muted'>No other container shares its network.</p>
  const running = plan.dependents.filter(dependent => dependent.running)
  const stopped = plan.dependents.filter(dependent => !dependent.running)
  return (
    <div className='grid gap-2 text-sm'>
      <p>
        {running.length
          ? `These containers share ${plan.containerName}'s network and lose it while it restarts. ` +
            'Rebroid restarts them after it:'
          : `These containers share ${plan.containerName}'s network. They are stopped, so Rebroid leaves them alone:`}
      </p>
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

export const KeepAttachedField = ({
  gateway,
  checked,
  disabled,
  onCheckedChange
}: {
  gateway: EgressGateway
  checked: boolean
  disabled: boolean
  onCheckedChange: (checked: boolean) => void
}) => (
  <div className='grid gap-0.5 text-sm'>
    <label
      htmlFor={`keep-attached-box-${gateway.id}`}
      className='flex w-fit cursor-pointer items-center gap-3 font-medium'
    >
      <Checkbox
        id={`keep-attached-box-${gateway.id}`}
        checked={checked}
        disabled={disabled}
        aria-describedby={`keep-attached-${gateway.id}`}
        onCheckedChange={next => onCheckedChange(next === true)}
      />
      Keep attached
    </label>
    <p
      id={`keep-attached-${gateway.id}`}
      className='ps-7 text-foreground-muted'
    >
      When {gateway.containerName} is recreated without the network, for example by{' '}
      <code className='font-mono text-xs'>docker compose up</code>, Rebroid attaches it again the same way.
    </p>
  </div>
)

const copy = (gateway: EgressGateway, mode: EgressGatewayAttachMode, phase: Phase) => {
  const container = gateway.containerName
  const network = gateway.egressNetworkName
  if (phase.kind === 'restart')
    return {
      title: `Restart ${container} to attach the network?`,
      description:
        `Rebroid stops ${container}, attaches network ${network} and starts it again. ` + 'The VPN drops for a moment.',
      confirmLabel: mode === 'attach' ? 'Restart and attach' : 'Restart and rebuild',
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

/**
 * Mounted per gateway. Attaches without a restart first; when that does not work it asks again before it restarts
 * the VPN container and the containers that share its network.
 */
export const AttachEgressGatewayDialog = ({
  gateway,
  mode,
  api,
  onDone,
  onClosed
}: {
  gateway: EgressGateway
  mode: EgressGatewayAttachMode
  api: Pick<EgressGatewaysApi, 'attachPlan' | 'attach' | 'rebuild'>
  onDone: (result: EgressGatewayAttachResult) => void
  onClosed: () => void
}) => {
  const [open, setOpen] = useState(true)
  const [plan, setPlan] = useState<EgressGatewayAttachPlan | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'routes' })
  const [keepAttached, setKeepAttached] = useState(gateway.keepAttached)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void api.attachPlan(gateway.id).then(result => {
      if (!active) return
      if (result.ok) setPlan(result.data)
      else setError(result.error.message)
    })
    return () => {
      active = false
    }
  }, [api, gateway.id])

  const confirm = async () => {
    setPending(true)
    setError('')
    try {
      const restart = phase.kind === 'restart'
      const result =
        mode === 'attach'
          ? await api.attach(gateway.id, { keepAttached, ...(restart && { restart: true }) })
          : await api.rebuild(gateway.id, restart ? { allowRestart: true } : {})
      if (!result.ok) {
        setError(result.error.message)
        return
      }
      if (result.data.status === 'restart-needed') {
        setPhase({ kind: 'restart', reason: result.data.message })
        return
      }
      onDone(result.data.result)
      setOpen(false)
    } finally {
      setPending(false)
    }
  }

  const text = copy(gateway, mode, phase)
  return (
    <ConfirmMutationDialog
      open={open}
      tone='warning'
      title={text.title}
      description={text.description}
      confirmLabel={text.confirmLabel}
      pending={pending}
      pendingLabel={text.pendingLabel}
      confirmDisabled={mode === 'attach' && plan?.containerFound === false}
      error={error}
      onConfirm={() => void confirm()}
      onOpenChange={next => {
        if (!next) setOpen(false)
      }}
      onClosed={onClosed}
    >
      {phase.kind === 'restart' ? (
        <>
          <Notice
            tone='warning'
            title='Attaching without a restart did not work'
            description={phase.reason}
          />
          <SharedNetworkContainers plan={plan} />
        </>
      ) : null}
      {mode === 'rebuild' && plan?.networkProblem ? (
        <Notice
          tone='info'
          title={`Network ${plan.egressNetworkName} is recreated`}
          description={plan.networkProblem}
        />
      ) : null}
      {plan && !plan.containerFound ? (
        <Notice
          tone='warning'
          title={`No container named ${gateway.containerName}`}
          description='Start it, or edit this gateway to choose another container.'
        />
      ) : null}
      {mode === 'attach' ? (
        <KeepAttachedField
          gateway={gateway}
          checked={keepAttached}
          disabled={pending}
          onCheckedChange={setKeepAttached}
        />
      ) : null}
    </ConfirmMutationDialog>
  )
}

/** What a finished attach or rebuild tells the admin. */
export const attachOutcomeToast = (
  mode: EgressGatewayAttachMode,
  result: EgressGatewayAttachResult
): { title: string; description: string; variant: 'success' | 'warning' } => {
  const { gateway } = result
  const failed = result.notRestarted.length
    ? ` Could not restart ${result.notRestarted.map(({ name, reason }) => `${name} (${reason.replace(/\.$/, '')})`).join(', ')}: ` +
      `restart ${result.notRestarted.length === 1 ? 'it' : 'them'} yourself.`
    : ''
  const restarted = result.restarted.length ? ` Restarted ${result.restarted.join(', ')}.` : ''
  const next = ' Rebroid is starting the egress adapter; test the gateway once it shows Connected.'
  const title = mode === 'rebuild' ? `${gateway.name} rebuilt` : `${gateway.containerName} attached`
  if (result.method === 'restart')
    return {
      title,
      description:
        `Rebroid restarted ${gateway.containerName} to attach network ${gateway.egressNetworkName}.` +
        `${restarted}${failed}${next}`,
      variant: failed ? 'warning' : 'success'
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
