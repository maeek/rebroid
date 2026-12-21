'use client'

import { useState } from 'react'
import { IconCheck, IconCircle, IconLoader2, IconX } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { reconnectHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { connectStages, hostReasonCode, virtualMachineHostsQueryKey, type ConnectStage } from './host-model'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const failureCodes = [
  'connection-refused',
  'connect-timeout',
  'connection-lost',
  'authentication-failed',
  'key_unavailable',
  'host-key-changed',
  'version-unsupported',
  'protocol-error',
  'unknown'
] as const
type FailureCode = (typeof failureCodes)[number]

const failureCode = (stage: ConnectStage, host: VirtualMachineHost): FailureCode => {
  if (stage.id === 'hostKey') return 'host-key-changed'
  if (host.state.state === 'unsupported') return 'version-unsupported'
  return failureCodes.find(code => code === stage.failure) ?? 'unknown'
}

/** What happens next, and whether the admin has anything to do, by what is stopping the connection. */
const nextKey = (host: VirtualMachineHost) => {
  const { state } = host.state
  if (state === 'connected') return 'connected'
  if (state === 'disabled') return 'disabled'
  if (state === 'connecting') return 'connecting'
  if (state === 'host-key-changed') return 'hostKeyChanged'
  const code = hostReasonCode(host)
  if (code === 'authentication-failed') return 'authorize'
  if (code === 'key_unavailable') return 'keyUnavailable'
  return 'retrying'
}

const StageIcon = ({ status }: { status: ConnectStage['status'] }) => {
  const className = 'size-4 shrink-0'
  if (status === 'done')
    return (
      <IconCheck
        aria-hidden='true'
        className={cn(className, 'text-success')}
      />
    )
  if (status === 'failed')
    return (
      <IconX
        aria-hidden='true'
        className={cn(className, 'text-danger')}
      />
    )
  if (status === 'active')
    return (
      <IconLoader2
        aria-hidden='true'
        className={cn(className, 'animate-spin text-foreground-muted motion-reduce:animate-none')}
      />
    )
  return (
    <IconCircle
      aria-hidden='true'
      className={cn(className, 'text-foreground-muted/60')}
    />
  )
}

/** Makes the host's connection attempt now and puts the answer, the host after that attempt, into the hosts list. */
export const useTryNow = (host: VirtualMachineHost) => {
  const t = useTranslations('virtualMachines.hosts.connect')
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const [pending, setPending] = useState(false)
  const tryNow = async () => {
    if (pending) return
    setPending(true)
    try {
      const result = await reconnectHostAction(host.id)
      if (!result.ok) {
        toast({
          title: t('tryNowFailed'),
          ...failureText.toastFields(new ActionResultError(result.error)),
          variant: 'danger'
        })
        return
      }
      queryClient.setQueryData<VirtualMachineHost[]>(virtualMachineHostsQueryKey, current =>
        current?.map(candidate => (candidate.id === result.data.id ? result.data : candidate))
      )
      void queryClient.invalidateQueries({ queryKey: virtualMachineHostsQueryKey })
    } finally {
      setPending(false)
    }
  }
  return { pending, tryNow }
}

/**
 * Where a host's first connection stands, read from its live state: each stage, what Rebroid could not do when one
 * failed, and what happens next. The orchestrator retries by itself, 1 to 30 seconds apart; "Try now" asks for an
 * attempt at once and shows its outcome.
 */
export const HostConnectStatus = ({
  host,
  className,
  part = 'all',
  attempt
}: {
  host: VirtualMachineHost
  className?: string
  /** A Try now shared with the other part of the same page, so both show the attempt. */
  attempt?: ReturnType<typeof useTryNow>
  /** One half of it, for a page that lays the checklist and what happens next out apart. */
  part?: 'all' | 'checklist' | 'action'
}) => {
  const t = useTranslations('virtualMachines.hosts.connect')
  const own = useTryNow(host)
  const { pending, tryNow } = attempt ?? own
  // While an attempt runs, the checklist shows it starting over instead of the last failure.
  const shown =
    pending && host.state.state !== 'connected'
      ? ({ ...host, state: { ...host.state, state: 'connecting', reason: undefined } } as VirtualMachineHost)
      : host
  const stages = connectStages(shown)
  const next = nextKey(shown)
  const remote = host.remote
  const retries = next === 'authorize' || next === 'retrying' || next === 'connecting'
  const canTryNow = next === 'authorize' || next === 'retrying'

  return (
    <div className={cn('grid min-w-0 gap-3', part !== 'all' && 'gap-4', className)}>
      {part === 'action' ? null : (
        <ol
          aria-label={t('checklist')}
          className={cn('grid min-w-0 gap-2.5', part === 'checklist' && 'gap-0')}
        >
          {stages.map(stage => (
            <li
              key={stage.id}
              data-stage={stage.id}
              data-status={stage.status}
              className={cn(
                'grid min-w-0 grid-cols-[1rem_minmax(0,1fr)] items-start gap-x-3 gap-y-0.5',
                part === 'checklist' &&
                  'relative pb-5 before:absolute before:start-[7.5px] before:top-6 before:bottom-1 before:w-px before:bg-surface-border last:pb-0 last:before:hidden'
              )}
            >
              <span className='pt-0.5'>
                <StageIcon status={stage.status} />
              </span>
              <div className='grid min-w-0 gap-0.5'>
                <p className={cn('text-sm leading-5', stage.status === 'pending' && 'text-foreground-muted')}>
                  {t(`stage.${stage.id}`)}
                  <span className='sr-only'>{`: ${t(`stageStatus.${stage.status}`)}`}</span>
                </p>
                {stage.status === 'failed' ? (
                  <p className='text-xs leading-relaxed text-foreground-muted [overflow-wrap:anywhere]'>
                    {t(`failure.${failureCode(stage, host)}`, {
                      address: remote?.address ?? '',
                      port: String(remote?.port ?? 22),
                      user: remote?.username ?? ''
                    })}
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}
      {part === 'checklist' ? null : (
        <div className='grid min-w-0 gap-3'>
          <div
            role='status'
            className='grid gap-1 text-sm leading-relaxed'
          >
            <p className={cn(part === 'action' && 'font-medium')}>{t(`next.${next}`)}</p>
            {retries ? <p className='text-xs text-foreground-muted'>{t('autoRetry')}</p> : null}
          </div>
          {canTryNow ? (
            <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
              <MutationButton
                type='button'
                variant='secondary'
                size={part === 'action' ? 'md' : 'sm'}
                pending={pending}
                pendingLabel={t('trying')}
                onClick={() => void tryNow()}
              >
                {t('tryNow')}
              </MutationButton>
              <span className='text-xs text-foreground-muted'>{t('tryNowNote')}</span>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
