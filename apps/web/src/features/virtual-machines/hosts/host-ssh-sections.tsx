'use client'

import { useId, useState } from 'react'
import { IconPlugConnected, IconPlugConnectedX } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { acceptHostKeyAction, rekeyHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { SettingsBlock, SettingsItem } from '@/shared/ui/settings/settings-layout'
import { HostAccessKey } from './host-access-key'
import { HostConnectStatus, useTryNow } from './host-connect-status'
import { hostKeyChange, hostKeyUnavailable, hostPublicKeyQueryKey } from './host-model'
import { useHostCache } from './use-host-cache'
import type { ActionError } from '@/shared/actions/action-result'
import type { VirtualMachineHost, VirtualMachineHostPublicKey } from '@/shared/contracts/virtual-machines'

/** The key a re-key produced. It is held by the page that asked and is never cached or read back from the server. */
export type RekeyedKey = VirtualMachineHostPublicKey

const useRekey = (host: VirtualMachineHost, onKey: (key: RekeyedKey) => void) => {
  const t = useTranslations('virtualMachines.hosts')
  const queryClient = useQueryClient()
  const cache = useHostCache()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ActionError | null>(null)
  const rekey = async () => {
    setPending(true)
    setError(null)
    try {
      const result = await rekeyHostAction(host.id)
      if (!result.ok) {
        setError(result.error)
        return false
      }
      queryClient.removeQueries({ queryKey: hostPublicKeyQueryKey(host.id) })
      onKey(result.data)
      void cache.refresh()
      toast({ title: t('toasts.rekeyed'), variant: 'success' })
      return true
    } finally {
      setPending(false)
    }
  }
  return { pending, error, rekey, clearError: () => setError(null) }
}

const KeyChangedNotice = ({ host }: { host: VirtualMachineHost }) => {
  const t = useTranslations('virtualMachines.hosts.keyChanged')
  const toasts = useTranslations('virtualMachines.hosts.toasts')
  const cache = useHostCache()
  const change = hostKeyChange(host)
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ActionError | null>(null)
  if (!change) return null

  const accept = async () => {
    if (!change.presented) return
    setPending(true)
    setError(null)
    try {
      const result = await acceptHostKeyAction(host.id, change.presented)
      if (!result.ok) {
        setError(result.error)
        return
      }
      cache.replace(result.data)
      void cache.refresh()
      setConfirming(false)
      toast({ title: toasts('accepted'), variant: 'success' })
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <Notice
        tone='danger'
        title={t('title')}
        description={
          change.presented ? (
            <div className='grid gap-1.5'>
              <p>{t('description')}</p>
              <dl className='grid gap-1 font-mono text-xs break-all text-foreground'>
                <div className='grid gap-0.5'>
                  <dt className='font-sans text-foreground-muted'>{t('pinned')}</dt>
                  <dd>{change.pinned ?? '—'}</dd>
                </div>
                <div className='grid gap-0.5'>
                  <dt className='font-sans text-foreground-muted'>{t('presented')}</dt>
                  <dd>{change.presented}</dd>
                </div>
              </dl>
            </div>
          ) : (
            t('missing')
          )
        }
        actions={
          <Button
            type='button'
            variant='secondary'
            size='sm'
            disabled={!change.presented}
            onClick={() => setConfirming(true)}
          >
            {t('accept')}
          </Button>
        }
      />
      {change.presented ? (
        <ConfirmMutationDialog
          open={confirming}
          tone='warning'
          title={t('confirmTitle', { name: host.name })}
          description={t('confirmDescription', { presented: change.presented })}
          confirmLabel={t('accept')}
          pending={pending}
          pendingLabel={t('confirmPending')}
          error={error?.message}
          onConfirm={() => void accept()}
          onOpenChange={next => {
            setConfirming(next)
            if (!next) setError(null)
          }}
        />
      ) : null}
    </>
  )
}

const KeyUnavailableNotice = ({
  host,
  onRekeyed
}: {
  host: VirtualMachineHost
  onRekeyed: (key: RekeyedKey) => void
}) => {
  const t = useTranslations('virtualMachines.hosts.keyUnavailable')
  const rekey = useRekey(host, onRekeyed)
  return (
    <Notice
      tone='warning'
      title={t('title')}
      description={rekey.error ? rekey.error.message : t('description')}
      requestId={rekey.error?.requestId}
      actions={
        <MutationButton
          type='button'
          variant='secondary'
          size='sm'
          pending={rekey.pending}
          pendingLabel={t('pending')}
          onClick={() => void rekey.rekey()}
        >
          {t('generate')}
        </MutationButton>
      }
    />
  )
}

/** The notice an SSH host's state asks the admin to act on. It leads the page, above the sections. */
export const SshStateNotice = ({
  host,
  onRekeyed
}: {
  host: VirtualMachineHost
  onRekeyed: (key: RekeyedKey) => void
}) => {
  if (host.state.state === 'host-key-changed') return <KeyChangedNotice host={host} />
  if (hostKeyUnavailable(host))
    return (
      <KeyUnavailableNotice
        host={host}
        onRekeyed={onRekeyed}
      />
    )
  return null
}

/** Says that SSH is the second choice, and leads to the command that moves the host to an agent. */
export const SshNotRecommendedNotice = ({ onSwitch }: { onSwitch: () => void }) => {
  const t = useTranslations('virtualMachines.hosts.ssh')
  return (
    <Notice
      title={t('title')}
      description={t('description')}
      actions={
        <Button
          type='button'
          size='sm'
          variant='secondary'
          onClick={onSwitch}
        >
          {t('switch')}
        </Button>
      }
    />
  )
}

/**
 * The first thing on the overview of an SSH host that is not connected: what state it is in and since when, each
 * connection stage, what Rebroid does next and the way to try again at once.
 */
export const SshConnectionProblem = ({ host }: { host: VirtualMachineHost }) => {
  const t = useTranslations('virtualMachines.hosts')
  const { state, since } = host.state
  const attempt = useTryNow(host)
  const failed =
    !attempt.pending && (state === 'unreachable' || state === 'unsupported' || state === 'host-key-changed')
  const Icon = failed ? IconPlugConnectedX : IconPlugConnected
  let problemKey: 'unreachable' | 'connecting' | 'disabled' = 'connecting'
  if (failed) problemKey = 'unreachable'
  else if (state === 'disabled') problemKey = 'disabled'
  return (
    <section
      aria-labelledby='host-connection-problem'
      className={cn(panelSurfaceClassName, '@container p-6 max-sm:p-4')}
    >
      <div className='grid gap-6 @3xl:grid-cols-[minmax(0,32rem)_minmax(0,22rem)] @3xl:gap-16'>
        <div className='grid content-start gap-4'>
          <div className='flex items-start gap-3'>
            <span
              className={cn(
                'grid size-9 shrink-0 place-items-center rounded-full',
                failed ? 'bg-danger/14 text-danger' : 'bg-warning/14 text-warning'
              )}
            >
              <Icon
                aria-hidden='true'
                className='size-4.5'
              />
            </span>
            <div className='grid min-w-0 gap-1'>
              <h2
                id='host-connection-problem'
                className='text-lg font-medium'
              >
                {t(`problem.${problemKey}`, { name: host.name })}
              </h2>
              {since ? (
                <p className='text-sm text-foreground-muted'>
                  {t('problem.since')} <DataGridTime value={since} />
                </p>
              ) : null}
            </div>
          </div>
          <HostConnectStatus
            host={host}
            part='action'
            attempt={attempt}
            className='@3xl:ps-12'
          />
        </div>
        <HostConnectStatus
          host={host}
          part='checklist'
          attempt={attempt}
        />
      </div>
    </section>
  )
}

/**
 * The access key inside Connection, collapsed. A key that has not connected yet can be shown so it can be installed.
 * Once the host has connected with it, nothing shows or returns it again: the only action is a new key, which is
 * shown here until the admin leaves the page.
 */
export const SshAccessKey = ({
  host,
  rekeyed,
  onRekeyed
}: {
  host: VirtualMachineHost
  rekeyed: RekeyedKey | null
  onRekeyed: (key: RekeyedKey) => void
}) => {
  const t = useTranslations('virtualMachines.hosts.accessKeySection')
  const rekey = useRekey(host, onRekeyed)
  const [confirming, setConfirming] = useState(false)
  const [open, setOpen] = useState(false)
  const id = useId()
  const authorized = host.ssh?.keyAuthorized ?? false
  const username = host.ssh?.username ?? ''
  const expanded = open || rekeyed !== null
  const canShow = !authorized && rekeyed === null
  let summary = t('summaryWaiting', { user: username })
  if (rekeyed) summary = t('summaryRekeyed')
  else if (authorized) summary = t('summaryAuthorized')
  return (
    <>
      <SettingsItem
        title={t('title')}
        description={summary}
      >
        <div className='flex flex-wrap items-center justify-end gap-2'>
          <Button
            type='button'
            variant='secondary'
            size='sm'
            onClick={() => setConfirming(true)}
          >
            {t('rekey')}
          </Button>
          {canShow ? (
            <Button
              type='button'
              variant='secondary'
              size='sm'
              aria-expanded={expanded}
              aria-controls={id}
              onClick={() => setOpen(current => !current)}
            >
              {expanded ? t('hide') : t('show')}
            </Button>
          ) : null}
        </div>
      </SettingsItem>
      {expanded ? (
        <SettingsBlock className='max-w-3xl'>
          <div
            id={id}
            className='grid min-w-0 gap-5'
          >
            {rekeyed ? (
              <>
                <Notice
                  tone='warning'
                  title={t('rekeyedTitle')}
                  description={t('rekeyedDescription')}
                />
                <HostAccessKey
                  hostId={host.id}
                  username={username}
                  fixed={rekeyed}
                />
              </>
            ) : (
              <HostAccessKey
                hostId={host.id}
                username={username}
              />
            )}
          </div>
        </SettingsBlock>
      ) : null}
      <ConfirmMutationDialog
        open={confirming}
        tone='warning'
        title={t('rekeyTitle', { name: host.name })}
        description={authorized ? t('rekeyDescriptionAuthorized') : t('rekeyDescription')}
        confirmLabel={t('rekey')}
        pending={rekey.pending}
        pendingLabel={t('rekeyPending')}
        error={rekey.error?.message}
        onConfirm={() => void rekey.rekey().then(ok => ok && setConfirming(false))}
        onOpenChange={next => {
          setConfirming(next)
          if (!next) rekey.clearError()
        }}
      />
    </>
  )
}
