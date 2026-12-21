'use client'

import { useId, useState, type ReactNode } from 'react'
import { IconPlugConnected, IconPlugConnectedX } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import {
  acceptHostKeyAction,
  rekeyHostAction,
  removeHostAction,
  updateHostAction
} from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import {
  SettingsBlock,
  SettingsField,
  SettingsItem,
  SettingsSection,
  SettingsSections
} from '@/shared/ui/settings/settings-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { HostAccessKey } from './host-access-key'
import { HostConnectStatus, useTryNow } from './host-connect-status'
import { hostConsoleSession, hostKeyChange, hostKeyUnavailable, virtualMachineHostsQueryKey } from './host-model'
import type { HostConsoleState } from '@/shared/contracts/virtual-machine-host-console'
import type {
  VirtualMachineHost,
  VirtualMachineHostPublicKey,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'

/** Replaces one host in the cached list, so every view of it agrees before the next read. */
const useHostCache = () => {
  const queryClient = useQueryClient()
  return {
    replace: (host: VirtualMachineHost) =>
      queryClient.setQueryData<VirtualMachineHost[]>(virtualMachineHostsQueryKey, current =>
        current?.map(candidate => (candidate.id === host.id ? host : candidate))
      ),
    refresh: () => queryClient.invalidateQueries({ queryKey: virtualMachineHostsQueryKey })
  }
}

/** The key a re-key produced. It is held by the page that asked and is never cached or read back from the server. */
export type RekeyedKey = VirtualMachineHostPublicKey

const useRekey = (host: VirtualMachineHost, onKey: (key: RekeyedKey) => void) => {
  const t = useTranslations('virtualMachines.hosts')
  const queryClient = useQueryClient()
  const cache = useHostCache()
  const failureText = useFailureText()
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
      queryClient.removeQueries({ queryKey: ['virtual-machines', 'host-key', host.id] })
      onKey(result.data)
      void cache.refresh()
      toast({ title: t('toasts.rekeyed'), variant: 'success' })
      return true
    } finally {
      setPending(false)
    }
  }
  return {
    pending,
    error,
    rekey,
    clearError: () => setError(null),
    failureToast: () => (error ? failureText.toast(t('toasts.rekeyFailed'), new ActionResultError(error)) : undefined)
  }
}

export const KeyChangedNotice = ({ host }: { host: VirtualMachineHost }) => {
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

export const KeyUnavailableNotice = ({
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

const StatusNotice = ({ host, onRekeyed }: { host: VirtualMachineHost; onRekeyed: (key: RekeyedKey) => void }) => {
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

/** The notice a host's state asks the admin to act on. It leads the page, above the sections. */
export const HostStateNotice = ({
  host,
  onRekeyed
}: {
  host: VirtualMachineHost
  onRekeyed: (key: RekeyedKey) => void
}) => (
  <StatusNotice
    host={host}
    onRekeyed={onRekeyed}
  />
)

/** What the host reports about itself, laid out like a container's overview. Its state is shown under the name. */
/**
 * The first thing on the overview of a remote host that is not connected: what state it is in and since when, each
 * connection stage, what Rebroid does next and the way to try again at once.
 */
export const HostConnectionProblem = ({ host }: { host: VirtualMachineHost }) => {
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

export const HostOverviewSection = ({
  host,
  machineCount,
  console: consoleState
}: {
  host: VirtualMachineHost
  machineCount?: number
  console?: HostConsoleState
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const reasons = useTranslations('virtualMachines.hostReason')
  const { info, reason, since } = host.state
  const knownReason = reason && reasons.has(reason.code as 'unknown')
  const reasonText = knownReason ? reasons(reason.code as 'unknown') : reason?.message
  const connecting = host.kind === 'ssh' && host.state.state !== 'connected'
  const session = hostConsoleSession(consoleState)
  const fields: DetailField[] = [
    ...(since ? [{ label: t('overview.since'), value: <DataGridTime value={since} /> }] : []),
    ...(info
      ? [
          { label: t('overview.hostname'), value: info.hostname },
          { label: t('overview.libvirt'), value: info.libvirtVersion },
          { label: t('overview.qemu'), value: info.qemuVersion },
          { label: t('overview.kvm'), value: t(info.kvm ? 'kvm.yes' : 'kvm.no') }
        ]
      : []),
    ...(machineCount === undefined ? [] : [{ label: t('overview.machines'), value: machineCount }]),
    ...(host.kind === 'ssh' && session !== 'unknown'
      ? [{ label: t('overview.console'), value: t(`console.${session}`) }]
      : []),
    ...(consoleState?.failure
      ? [
          {
            label: t('overview.consoleFailure'),
            value: (
              <>
                {t(`console.failure.${consoleState.failure.reason}`)} <DataGridTime value={consoleState.failure.at} />
              </>
            ),
            fullWidth: true
          }
        ]
      : []),
    ...(!connecting && reasonText ? [{ label: t('overview.reason'), value: reasonText, fullWidth: true }] : [])
  ]
  return (
    <SettingsSection title={t('overview.title')}>
      <SettingsBlock>{fields.length > 0 ? <DetailFields fields={fields} /> : null}</SettingsBlock>
    </SettingsSection>
  )
}

type Draft = { name: string; address: string; port: string; username: string; enabled: boolean; poolSize: string }

const draftOf = (host: VirtualMachineHost): Draft => ({
  name: host.name,
  address: host.remote?.address ?? '',
  port: String(host.remote?.port ?? 22),
  username: host.remote?.username ?? '',
  enabled: host.remote?.enabled ?? true,
  poolSize: String(host.remote?.poolSize ?? 3)
})

const formId = 'host-connection-form'

/** The connection form follows the settings pages: one floating bar saves or discards, and leaving asks first. */
export const HostConnectionSection = ({
  host,
  lead,
  access,
  children
}: {
  host: VirtualMachineHost
  /** A notice that leads the page, above the form. */
  lead?: ReactNode
  /** Rows that belong to Connection but sit outside the form, such as the access key. */
  access?: ReactNode
  /** The sections that follow the connection form, kept in the same column. */
  children?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.hosts.connection')
  const toasts = useTranslations('virtualMachines.hosts.toasts')
  const failureText = useFailureText()
  const cache = useHostCache()
  const serverDraft = draftOf(host)
  const serverKey = JSON.stringify(serverDraft)
  const [committed, setCommitted] = useState(serverDraft)
  const [draft, setDraft] = useState(serverDraft)
  const [seen, setSeen] = useState(serverKey)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ActionError | null>(null)
  const saveFeedback = useSaveFeedback(JSON.stringify(draft))
  const changeCount = (Object.keys(committed) as (keyof Draft)[]).filter(key => draft[key] !== committed[key]).length
  const ready = draft.name.trim() !== '' && draft.address.trim() !== '' && draft.username.trim() !== ''

  // A change from outside, such as another admin's save, becomes the baseline; edits in progress stay.
  if (seen !== serverKey) {
    setSeen(serverKey)
    setCommitted(serverDraft)
    if (changeCount === 0) setDraft(serverDraft)
  }

  const set = (patch: Partial<Draft>) => {
    setError(null)
    setDraft(current => ({ ...current, ...patch }))
  }
  const discard = () => {
    setError(null)
    setDraft(committed)
  }

  const save = async () => {
    if (changeCount === 0 || !ready || pending) return
    saveFeedback.resetSaveFeedback()
    setPending(true)
    setError(null)
    try {
      const result = await updateHostAction(host.id, {
        name: draft.name.trim(),
        address: draft.address.trim(),
        port: Number(draft.port),
        username: draft.username.trim(),
        enabled: draft.enabled,
        poolSize: Number(draft.poolSize)
      })
      if (!result.ok) {
        setError(result.error)
        if (!result.error.fieldErrors)
          toast({
            title: toasts('saveFailed'),
            ...failureText.toastFields(new ActionResultError(result.error)),
            variant: 'danger'
          })
        return
      }
      const saved = draftOf(result.data)
      cache.replace(result.data)
      setSeen(JSON.stringify(saved))
      setCommitted(saved)
      setDraft(saved)
      saveFeedback.confirmSaved(JSON.stringify(saved))
      void cache.refresh()
    } finally {
      setPending(false)
    }
  }

  const fieldError = (field: string) => error?.fieldErrors?.[field]?.[0]
  return (
    <FieldChangesProvider
      value={draft}
      baseline={committed}
    >
      <SettingsSections>
        {lead}
        <SettingsSection
          title={t('title')}
          description={t('description')}
        >
          <form
            id={formId}
            className='divide-y divide-surface-border/45'
            onSubmit={event => {
              event.preventDefault()
              void save()
            }}
          >
            <fieldset
              disabled={pending}
              className='min-w-0 divide-y divide-surface-border/45'
            >
              <SettingsField
                label={t('name')}
                controlId='host-name'
                field='name'
                error={fieldError('name')}
              >
                <Input
                  id='host-name'
                  name='name'
                  required
                  maxLength={80}
                  autoComplete='off'
                  value={draft.name}
                  onChange={event => set({ name: event.target.value })}
                />
              </SettingsField>
              <SettingsField
                label={t('address')}
                controlId='host-address'
                field='address'
                error={fieldError('address')}
              >
                <Input
                  id='host-address'
                  name='address'
                  required
                  autoComplete='off'
                  autoCapitalize='none'
                  spellCheck={false}
                  value={draft.address}
                  onChange={event => set({ address: event.target.value })}
                />
              </SettingsField>
              <SettingsField
                label={t('port')}
                controlId='host-port'
                field='port'
                error={fieldError('port')}
              >
                <Input
                  id='host-port'
                  name='port'
                  type='number'
                  inputMode='numeric'
                  min={1}
                  max={65_535}
                  value={draft.port}
                  onChange={event => set({ port: event.target.value })}
                />
              </SettingsField>
              <SettingsField
                label={t('username')}
                description={t('usernameDescription')}
                controlId='host-username'
                field='username'
                error={fieldError('username')}
              >
                <Input
                  id='host-username'
                  name='username'
                  required
                  autoComplete='off'
                  autoCapitalize='none'
                  spellCheck={false}
                  value={draft.username}
                  onChange={event => set({ username: event.target.value })}
                />
              </SettingsField>
              <SettingsField
                label={t('poolSize')}
                description={t('poolSizeDescription')}
                controlId='host-pool-size'
                field='poolSize'
                error={fieldError('poolSize')}
              >
                <Input
                  id='host-pool-size'
                  name='poolSize'
                  type='number'
                  inputMode='numeric'
                  min={1}
                  max={4}
                  value={draft.poolSize}
                  onChange={event => set({ poolSize: event.target.value })}
                />
              </SettingsField>
              <SettingsField
                label={t('enabled')}
                description={t('enabledDescription')}
                controlId='host-enabled'
                field='enabled'
              >
                <Switch
                  id='host-enabled'
                  checked={draft.enabled}
                  onCheckedChange={enabled => set({ enabled })}
                />
              </SettingsField>
            </fieldset>
          </form>
          {access}
        </SettingsSection>
        {children}
      </SettingsSections>
      <UnsavedChangesBar
        changeCount={changeCount}
        saving={pending}
        saved={saveFeedback.saved}
        saveDisabled={!ready}
        form={formId}
        note={t('applies')}
        onDiscard={discard}
      />
      <UnsavedChangesGuard
        dirty={changeCount > 0}
        onDiscard={discard}
      />
    </FieldChangesProvider>
  )
}

/**
 * The access key inside Connection, collapsed. A key that has not connected yet can be shown so it can be installed.
 * Once the host has connected with it, nothing shows or returns it again: the only action is a new key, which is
 * shown here until the admin leaves the page.
 */
export const HostAccessKeyArea = ({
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
  const authorized = host.remote?.keyAuthorized ?? false
  const username = host.remote?.username ?? ''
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

const HostRemoveImpact = ({ machines }: { machines?: readonly VirtualMachineSummary[] }) => {
  const t = useTranslations('virtualMachines.hosts.remove.impact')
  if (!machines) return <p className='text-sm text-foreground-muted'>{t('unknown')}</p>
  if (machines.length === 0) return <p className='text-sm text-foreground-muted'>{t('none')}</p>
  return (
    <div className='grid gap-1.5'>
      <p className='text-sm font-medium'>{t('title', { count: machines.length })}</p>
      <ul
        aria-label={t('title', { count: machines.length })}
        className='scrollbar-thin grid max-h-40 gap-1 overflow-y-auto text-sm text-foreground-muted'
      >
        {machines.map(machine => (
          <li
            key={machine.uuid}
            className='truncate'
          >
            {virtualMachineName(machine)}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** `machines` is the live list of the host's machines; `undefined` while its inventory is unavailable. */
export const HostRemoveSection = ({
  host,
  machines
}: {
  host: VirtualMachineHost
  machines?: readonly VirtualMachineSummary[]
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const router = useRouter()
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ActionError | null>(null)

  const remove = async () => {
    setPending(true)
    setError(null)
    try {
      const result = await removeHostAction(host.id)
      if (!result.ok) {
        setError(result.error)
        return
      }
      queryClient.setQueryData<VirtualMachineHost[]>(virtualMachineHostsQueryKey, current =>
        current?.filter(candidate => candidate.id !== host.id)
      )
      setConfirming(false)
      toast({ title: t('toasts.removed'), variant: 'success' })
      router.replace('/virtual-machines/hosts')
    } finally {
      setPending(false)
    }
  }

  return (
    <SettingsSection
      title={t('remove.section')}
      tone='danger'
    >
      <SettingsItem
        title={t('remove.title')}
        description={t('remove.description', { name: host.name })}
      >
        <Button
          type='button'
          variant='danger'
          size='sm'
          onClick={() => setConfirming(true)}
        >
          {t('remove.action')}
        </Button>
      </SettingsItem>
      <ConfirmMutationDialog
        open={confirming}
        title={t('remove.confirmTitle', { name: host.name })}
        description={t('remove.dialogDescription', { name: host.name })}
        confirmationText={host.name}
        confirmLabel={t('remove.confirm')}
        pending={pending}
        pendingLabel={t('remove.pending')}
        error={error?.message}
        onConfirm={() => void remove()}
        onOpenChange={next => {
          setConfirming(next)
          if (!next) setError(null)
        }}
      >
        <HostRemoveImpact machines={machines} />
      </ConfirmMutationDialog>
    </SettingsSection>
  )
}
