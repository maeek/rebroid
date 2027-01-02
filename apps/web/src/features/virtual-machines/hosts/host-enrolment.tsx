'use client'

import { useEffect, useState } from 'react'
import { IconLoader2 } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { enrolHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { AgentCommandBlock, type AgentCommandFormat } from './agent-command'
import { virtualMachineHostsQueryKey } from './host-model'
import { useHostCache } from './use-host-cache'
import { useHostReason } from './use-host-reason'
import type { AgentServices } from './agent-services'
import type { VirtualMachineHost, VirtualMachineHostEnrolment } from '@/shared/contracts/virtual-machines'

const agentContainer = 'rebroid-host-agent'
const firewallContainer = 'rebroid-host-firewall'

/** Whether the agent of the newest command is the one connected now. Until then the host keeps what it had. */
export const enrolledAgentConnected = (host: VirtualMachineHost) =>
  host.openEnrolment === null && host.kind === 'agent' && host.state.state === 'connected'

/** What names the agent that has connected. */
export const connectedAgent = (host: VirtualMachineHost) => ({
  hostname: host.state.info?.hostname ?? host.name,
  address: host.agent?.address ?? ''
})

/** The command of one host. It stays in this state only: nothing caches it, and it cannot be read back. */
export const useHostEnrolment = (initial?: VirtualMachineHostEnrolment) => {
  const t = useTranslations('virtualMachines.hosts.agent')
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const cache = useHostCache()
  const [enrolment, setEnrolment] = useState(initial ?? null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ActionError | null>(null)
  const renew = async (
    host: VirtualMachineHost,
    address: string,
    { docker, containerWorkspaces }: Omit<AgentServices, 'virtualMachines'>
  ) => {
    setPending(true)
    setError(null)
    try {
      const result = await enrolHostAction({ hostId: host.id, address, docker, containerWorkspaces })
      if (result.ok) {
        // A read from before the command would show the agent it replaces as the new one.
        await queryClient.cancelQueries({ queryKey: virtualMachineHostsQueryKey })
        cache.replace({ ...host, openEnrolment: { refusal: null } })
        setEnrolment(result.data)
        void cache.refresh()
        return
      }
      setError(result.error)
      if (!result.error.fieldErrors)
        toast({
          title: t('renewFailed'),
          ...failureText.toastFields(new ActionResultError(result.error)),
          variant: 'danger'
        })
    } finally {
      setPending(false)
    }
  }
  return {
    enrolment,
    pending,
    error,
    renew,
    open: (created: VirtualMachineHostEnrolment) => setEnrolment(created),
    clear: () => {
      setEnrolment(null)
      setError(null)
    }
  }
}

const useExpired = (expiresAt: string) => {
  const [expired, setExpired] = useState<string | null>(null)
  useEffect(() => {
    const timer = setTimeout(() => setExpired(expiresAt), Date.parse(expiresAt) - Date.now())
    return () => clearTimeout(timer)
  }, [expiresAt])
  return expired === expiresAt
}

/** The command that starts a host's agent, until when it works, and whether the agent has connected. */
export const HostEnrolment = ({
  host,
  enrolment,
  renewing,
  replaces = false,
  hadFirewall = false,
  initialFormat = 'command',
  onRenew
}: {
  host: VirtualMachineHost
  enrolment: VirtualMachineHostEnrolment
  renewing?: boolean
  /** Whether an agent may run on the host already. Its container has the name the new one needs. */
  replaces?: boolean
  /** Whether the firewall for containers runs beside that agent. */
  hadFirewall?: boolean
  initialFormat?: AgentCommandFormat
  /** Offers a new command in place of an expired one. Omit it where the page has its own button. */
  onRenew?: () => void
}) => {
  const t = useTranslations('virtualMachines.hosts.agent')
  const [format, setFormat] = useState(initialFormat)
  const hostReason = useHostReason(host)
  // What keeps SSH from connecting says nothing about the agent.
  const refusal = host.openEnrolment?.refusal
  let reason = host.kind === 'ssh' ? undefined : hostReason
  if (refusal) reason = t(`refused.${refusal.reason}`, { address: refusal.address })
  const queryClient = useQueryClient()
  const timeIsUp = useExpired(enrolment.expiresAt)
  const connected = enrolledAgentConnected(host)
  const inTheWay = [
    agentContainer,
    hadFirewall || enrolment.command.includes(firewallContainer) ? firewallContainer : ''
  ]
  const removeCommand = `docker rm -f ${inTheWay.filter(Boolean).join(' ')}`
  // The stream reports states only: not that an agent was refused, or that it replaced a connected one.
  useVisibilityAwareInterval({
    enabled: !connected,
    intervalMs: 3000,
    task: () => queryClient.invalidateQueries({ queryKey: virtualMachineHostsQueryKey })
  })
  if (connected)
    return (
      <p
        role='status'
        className='text-sm'
      >
        {t('connected', connectedAgent(host))}
      </p>
    )
  // An agent that enrolled in time but has not connected is past the command: only its reason is left to show.
  if (timeIsUp && host.openEnrolment)
    return (
      <div className='flex flex-wrap items-center gap-3 text-sm'>
        <p
          role='status'
          className='text-warning'
        >
          {t('expired')}
        </p>
        {onRenew ? (
          <MutationButton
            type='button'
            size='sm'
            variant='secondary'
            pending={renewing}
            pendingLabel={t('renewPending')}
            onClick={onRenew}
          >
            {t('renew')}
          </MutationButton>
        ) : null}
      </div>
    )
  return (
    <div className='grid min-w-0 gap-4'>
      {timeIsUp ? null : (
        <AgentCommandBlock
          commands={enrolment}
          format={format}
          onFormatChange={setFormat}
          note={t.rich('commandDescription', {
            time: () => (
              <DateTimeValue
                compact
                value={enrolment.expiresAt}
              />
            )
          })}
        />
      )}
      {replaces && !timeIsUp ? (
        <p className='text-xs text-foreground-muted'>
          {t.rich('removeFirst', {
            command: () => <code className='select-all font-mono text-foreground'>{removeCommand}</code>
          })}
        </p>
      ) : null}
      <div
        role='status'
        className='grid gap-1 text-sm'
      >
        <p className='flex items-center gap-2 text-foreground-muted'>
          <IconLoader2
            aria-hidden
            className='size-4 shrink-0 motion-safe:animate-spin'
          />
          {t('waiting')}
        </p>
        {reason ? <p className='text-warning'>{reason}</p> : null}
      </div>
    </div>
  )
}
