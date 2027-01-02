'use client'

import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { machineColorOf } from '@rebroid/core/machines/colors'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice, noticeToneFor } from '@/components/ui/notice'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { useHydrated } from '@/hooks/use-hydrated'
import { toast } from '@/hooks/use-toast'
import { removeHostAction, updateHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { ActionResultError, unwrapActionResult, type ActionError } from '@/shared/actions/action-result'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { defaultAgentAddress } from '@/shared/model/virtual-machines/agent-address'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { MachineColorPicker } from '@/shared/ui/machine-icon/machine-color-picker'
import { ResourceLink } from '@/shared/ui/resource-link'
import {
  SettingsBlock,
  SettingsField,
  SettingsItem,
  SettingsSection,
  SettingsSections
} from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { useContainersOnHosts } from './agent-services-field'
import { connectedAgent, enrolledAgentConnected, HostEnrolment, useHostEnrolment } from './host-enrolment'
import { agentServesDocker, hostServes, hostStateTone, isLocalHost, virtualMachineHostsQueryKey } from './host-model'
import { useHostCache } from './use-host-cache'
import { useHostReason } from './use-host-reason'
import type { WorkspaceServers } from '@/shared/contracts/container-workspaces'
import type { HostConsoleState } from '@/shared/contracts/virtual-machine-host-console'
import type {
  UpdateVirtualMachineHostInput,
  VirtualMachineHost,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'
import type { Route } from 'next'

/** Leads the overview of a host whose agent is not connected: what state it is in, and why. */
export const AgentConnectionProblem = ({ host }: { host: VirtualMachineHost }) => {
  const t = useTranslations('virtualMachines.hosts.problem')
  const reason = useHostReason(host)
  const { state } = host.state
  if (state === 'connected' || state === 'host-key-changed') return null
  return (
    <Notice
      tone={noticeToneFor(hostStateTone(state))}
      title={t(state, { name: host.name })}
      description={reason}
    />
  )
}

/** Says that a second agent used the identity of this host. The overview leads to where a new command is made. */
export const AgentDuplicateNotice = ({
  host,
  linksToConnection = false
}: {
  host: VirtualMachineHost
  linksToConnection?: boolean
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const duplicate = host.agent?.duplicate
  if (!duplicate) return null
  return (
    <Notice
      tone='warning'
      title={t.rich('agent.duplicate', {
        address: duplicate.address,
        time: () => (
          <DateTimeValue
            compact
            value={duplicate.at}
          />
        )
      })}
      actions={
        linksToConnection ? (
          <ResourceLink href={pagePath('/admin/hosts/[hostId]/settings', { hostId: host.id })}>
            {t('views.settings')}
          </ResourceLink>
        ) : undefined
      }
    />
  )
}

/** Leads to what Rebroid shows of the host, or names it only while that feature is off. */
const ServiceLink = ({ href, children }: { href: Route | false; children: ReactNode }) =>
  href ? <ResourceLink href={href}>{children}</ResourceLink> : <span>{children}</span>

export const HostOverviewSection = ({
  host,
  virtualMachinesEnabled,
  dockerEnabled,
  localDocker,
  machineCount,
  console: consoleState
}: {
  host: VirtualMachineHost
  virtualMachinesEnabled: boolean
  dockerEnabled: boolean
  localDocker: boolean
  machineCount?: number
  /** The console channel of an SSH host. */
  console?: HostConsoleState
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const reason = useHostReason(host)
  const { info, since } = host.state
  const serves = hostServes(host, localDocker)
  const fields: DetailField[] = [
    ...(since ? [{ label: t('overview.since'), value: <DataGridTime value={since} /> }] : []),
    ...(serves
      ? [
          {
            label: t('overview.serves'),
            value: (
              <span className='flex flex-wrap gap-x-3'>
                {serves.libvirt ? (
                  <ServiceLink
                    href={
                      virtualMachinesEnabled &&
                      withQuery(pagePath('/admin/virtual-machines/machines'), { host: host.id })
                    }
                  >
                    {t('serves.libvirt')}
                  </ServiceLink>
                ) : null}
                {serves.docker ? (
                  <ServiceLink
                    href={dockerEnabled && withQuery(pagePath('/admin/docker/containers'), { host: host.id })}
                  >
                    {t('serves.docker')}
                  </ServiceLink>
                ) : null}
              </span>
            )
          }
        ]
      : []),
    ...(info
      ? [
          { label: t('overview.hostname'), value: info.hostname },
          { label: t('overview.libvirt'), value: info.libvirtVersion },
          { label: t('overview.qemu'), value: info.qemuVersion },
          { label: t('overview.kvm'), value: t(info.kvm ? 'kvm.yes' : 'kvm.no') }
        ]
      : []),
    ...(host.agent
      ? [
          { label: t('overview.agentVersion'), value: host.agent.version },
          { label: t('overview.agentAddress'), value: host.agent.address }
        ]
      : []),
    ...(machineCount === undefined ? [] : [{ label: t('overview.machines'), value: machineCount }]),
    ...(consoleState?.session ? [{ label: t('overview.console'), value: t(`console.${consoleState.session}`) }] : []),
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
    // The problem above the overview of the other kinds carries the reason.
    ...(isLocalHost(host) && reason ? [{ label: t('overview.reason'), value: reason, fullWidth: true }] : [])
  ]
  if (fields.length === 0) return null
  return (
    <SettingsSection title={t('overview.title')}>
      <SettingsBlock>
        <DetailFields fields={fields} />
      </SettingsBlock>
    </SettingsSection>
  )
}

type Draft = {
  name: string
  color: string
  enabled: boolean
  virtualMachines: boolean
  docker: boolean
  remoteDesktops: boolean
  address: string
  port: string
  username: string
}

const draftOf = (host: VirtualMachineHost): Draft => ({
  name: host.name,
  color: host.color,
  enabled: host.enabled,
  virtualMachines: host.virtualMachines,
  docker: host.docker,
  remoteDesktops: host.remoteDesktops,
  address: host.ssh?.address ?? '',
  port: String(host.ssh?.port ?? ''),
  username: host.ssh?.username ?? ''
})

/** Deployment configuration decides everything else about the local host. */
const localFields = ['name', 'color'] as const satisfies (keyof Draft)[]
const agentFields = [
  ...localFields,
  'enabled',
  'virtualMachines',
  'docker',
  'remoteDesktops'
] as const satisfies (keyof Draft)[]
const sshFields = [...localFields, 'enabled', 'address', 'port', 'username'] as const satisfies (keyof Draft)[]

const fieldsOf: Record<VirtualMachineHost['kind'], readonly (keyof Draft)[]> = {
  local: localFields,
  agent: agentFields,
  ssh: sshFields
}

/** The fields that differ, as the request takes them. */
const changesOf = (draft: Draft, fields: readonly (keyof Draft)[]): UpdateVirtualMachineHostInput => ({
  ...(fields.includes('name') && { name: draft.name.trim() }),
  ...(fields.includes('color') && { color: machineColorOf(draft.color) ?? undefined }),
  ...(fields.includes('enabled') && { enabled: draft.enabled }),
  ...(fields.includes('virtualMachines') && { virtualMachines: draft.virtualMachines }),
  ...(fields.includes('docker') && { docker: draft.docker }),
  ...(fields.includes('remoteDesktops') && { remoteDesktops: draft.remoteDesktops }),
  ...(fields.includes('address') && { address: draft.address.trim() }),
  ...(fields.includes('port') && { port: Number(draft.port) }),
  ...(fields.includes('username') && { username: draft.username.trim() })
})

const changedFields = (draft: Draft, host: VirtualMachineHost) => {
  const saved = draftOf(host)
  return fieldsOf[host.kind].filter(key => draft[key] !== saved[key])
}

type AgentFeatures = Pick<Draft, 'virtualMachines' | 'docker' | 'remoteDesktops'>
/** Whether containers can run on the host, and why not. */
export type HostContainers = WorkspaceServers['servers'][number]

/** Whether the firewall that containers need runs beside the agent. Unknown while the agent does not say. */
const hasContainerFirewall = ({ state, problem }: HostContainers) =>
  state === 'ready' ? problem?.code !== 'workspace_needs_firewall' : null

const containersTextKey = (containers: HostContainers) => {
  if (containers.state === 'outdated') return 'containerWorkspacesOutdated'
  return hasContainerFirewall(containers) === false ? 'containerWorkspacesMissing' : 'containerWorkspacesDescription'
}

const formId = 'host-connection-form'

const descriptionKeys = { local: 'localDescription', agent: 'description', ssh: 'sshDescription' } as const

/** What Rebroid uses of an agent, as far as it is on in Rebroid at all. Saved with the connection form. */
const HostFeaturesSection = ({
  host,
  virtualMachinesEnabled,
  dockerEnabled,
  remoteDesktopsEnabled,
  containers,
  value,
  disabled,
  onChange
}: {
  host: VirtualMachineHost
  virtualMachinesEnabled: boolean
  dockerEnabled: boolean
  remoteDesktopsEnabled: boolean
  containers?: HostContainers | null
  value: AgentFeatures
  disabled: boolean
  onChange: (patch: Partial<AgentFeatures>) => void
}) => {
  const t = useTranslations('virtualMachines.hosts.features')
  // Unknown while the agent is away.
  const withoutDocker = host.agent !== null && !agentServesDocker(host)
  if (!virtualMachinesEnabled && !dockerEnabled && !remoteDesktopsEnabled) return null
  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
    >
      {virtualMachinesEnabled ? (
        <SettingsField
          label={t('virtualMachines')}
          description={t(
            value.virtualMachines && !host.virtualMachines ? 'virtualMachinesTurnOn' : 'virtualMachinesDescription'
          )}
          controlId='host-virtual-machines'
          field='virtualMachines'
        >
          <Switch
            id='host-virtual-machines'
            disabled={disabled}
            checked={value.virtualMachines}
            onCheckedChange={virtualMachines => onChange({ virtualMachines })}
          />
        </SettingsField>
      ) : null}
      {dockerEnabled ? (
        <SettingsField
          label={t('docker')}
          description={t(withoutDocker ? 'dockerMissing' : 'dockerDescription')}
          controlId='host-docker'
          field='docker'
        >
          <Switch
            id='host-docker'
            disabled={disabled || withoutDocker}
            checked={value.docker && !withoutDocker}
            onCheckedChange={docker => onChange({ docker })}
          />
        </SettingsField>
      ) : null}
      {containers ? (
        <SettingsField
          label={t('containerWorkspaces')}
          description={t(containersTextKey(containers))}
        >
          <Badge variant={containers.state === 'ready' && !containers.problem ? 'success' : 'neutral'}>
            {t(containers.state === 'ready' && !containers.problem ? 'available' : 'unavailable')}
          </Badge>
        </SettingsField>
      ) : null}
      {remoteDesktopsEnabled ? (
        <SettingsField
          label={t('remoteDesktops')}
          description={t(
            host.remoteDesktops && !value.remoteDesktops ? 'remoteDesktopsTurnOff' : 'remoteDesktopsDescription'
          )}
          controlId='host-remote-desktops'
          field='remoteDesktops'
        >
          <Switch
            id='host-remote-desktops'
            disabled={disabled}
            checked={value.remoteDesktops}
            onCheckedChange={remoteDesktops => onChange({ remoteDesktops })}
          />
        </SettingsField>
      ) : null}
    </SettingsSection>
  )
}

/** The connection form follows the settings pages: one floating bar saves or discards, and leaving asks first. */
export const HostConnectionSection = ({
  host,
  virtualMachinesEnabled,
  dockerEnabled,
  remoteDesktopsEnabled,
  containers,
  lead,
  access,
  children
}: {
  host: VirtualMachineHost
  virtualMachinesEnabled: boolean
  dockerEnabled: boolean
  remoteDesktopsEnabled: boolean
  containers?: HostContainers | null
  /** Notices that lead the page, above the form. */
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
  const router = useRouter()
  const ssh = host.kind === 'ssh'
  const local = isLocalHost(host)
  // What the orchestrator says about single fields, next to them.
  const [refused, setRefused] = useState<ActionError['fieldErrors']>()
  const form = useSavedDraft({
    saved: host,
    toDraft: draftOf,
    save: async (draft, before) => {
      const changed = changedFields(draft, before)
      const saved = unwrapActionResult(await updateHostAction({ hostId: host.id, ...changesOf(draft, changed) }))
      cache.replace(saved)
      // Its name and color show in every list of the console.
      if (changed.includes('name') || changed.includes('color')) router.refresh()
      void cache.refresh()
      return saved
    },
    failed: error => {
      const fieldErrors = error instanceof ActionResultError ? error.failure.fieldErrors : undefined
      if (fieldErrors) setRefused(fieldErrors)
      else failureText.toast(toasts('saveFailed'), error)
    },
    countChanges: (draft, saved) => changedFields(draft, saved).length
  })
  const { draft, pending } = form
  const ready = draft.name.trim() !== '' && (!ssh || (draft.address.trim() !== '' && draft.username.trim() !== ''))

  const set = (patch: Partial<Draft>) => {
    setRefused(undefined)
    form.change(patch)
  }
  const discard = () => {
    setRefused(undefined)
    form.discard()
  }
  const save = async () => {
    if (form.bar.changeCount === 0 || !ready) return
    setRefused(undefined)
    await form.save()
  }

  const fieldError = (field: string) => refused?.[field]?.[0]
  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <SettingsSections>
        {lead}
        <SettingsSection
          title={t(local ? 'localTitle' : 'title')}
          description={t(descriptionKeys[host.kind])}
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
                label={t('color')}
                description={t('colorDescription')}
                field='color'
                error={fieldError('color')}
              >
                <MachineColorPicker
                  name={draft.name}
                  value={draft.color}
                  hasAutomatic={false}
                  onChange={color => color && set({ color })}
                />
              </SettingsField>
              {ssh ? (
                <>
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
                    error={fieldError('port') && t('portInvalid')}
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
                </>
              ) : null}
              {local ? null : (
                <SettingsField
                  label={t('enabled')}
                  description={t(ssh ? 'sshEnabledDescription' : 'enabledDescription')}
                  controlId='host-enabled'
                  field='enabled'
                >
                  <Switch
                    id='host-enabled'
                    checked={draft.enabled}
                    onCheckedChange={enabled => set({ enabled })}
                  />
                </SettingsField>
              )}
            </fieldset>
          </form>
          {access}
        </SettingsSection>
        {host.kind === 'agent' ? (
          <HostFeaturesSection
            host={host}
            virtualMachinesEnabled={virtualMachinesEnabled}
            dockerEnabled={dockerEnabled}
            remoteDesktopsEnabled={remoteDesktopsEnabled}
            containers={containers}
            value={draft}
            disabled={pending}
            onChange={set}
          />
        ) : null}
        {children}
      </SettingsSections>
      <UnsavedChanges
        {...form.bar}
        saveDisabled={!ready}
        form={formId}
        note={ssh ? t('applies') : undefined}
        onDiscard={discard}
      />
    </FieldChangesProvider>
  )
}

/** The host's agent: a new command. A host that has an agent asks before making one. */
export const HostAgentSection = ({
  host,
  virtualMachinesEnabled,
  dockerEnabled,
  containers
}: {
  host: VirtualMachineHost
  virtualMachinesEnabled: boolean
  dockerEnabled: boolean
  containers?: HostContainers | null
}) => {
  const t = useTranslations('virtualMachines.hosts.agent')
  const addDialog = useTranslations('virtualMachines.hosts.addDialog')
  const enrol = useHostEnrolment()
  const hydrated = useHydrated()
  const [edited, setEdited] = useState<string | null>(null)
  const address = edited ?? (hydrated ? defaultAgentAddress() : '')
  const [chosenDocker, setChosenDocker] = useState<boolean | null>(null)
  // Docker is all there is to an agent while virtual machines are off, in Rebroid or for this host.
  const choosesDocker = dockerEnabled && virtualMachinesEnabled && host.virtualMachines
  const docker = choosesDocker ? (chosenDocker ?? agentServesDocker(host)) : dockerEnabled
  const hasFirewall = containers ? hasContainerFirewall(containers) === true : false
  const [chosenContainers, setChosenContainers] = useState<boolean | null>(null)
  const choosesContainers = useContainersOnHosts().offered && docker
  const containerWorkspaces = choosesContainers && (chosenContainers ?? hasFirewall)
  const [confirming, setConfirming] = useState(false)
  const connected = enrol.enrolment !== null && enrolledAgentConnected(host)
  // The command has done its work, so it leaves the panel.
  const announceConnected = useEffectEvent(() => {
    toast({ title: t('connected', connectedAgent(host)), variant: 'success' })
    enrol.clear()
  })
  useEffect(() => {
    if (connected) announceConnected()
  }, [connected])
  const renew = () => {
    // The old agent goes away before the new one connects, and with it what it served.
    setChosenDocker(docker)
    setChosenContainers(containerWorkspaces)
    return enrol.renew(host, address.trim(), { docker, containerWorkspaces })
  }
  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
      actions={
        <MutationButton
          type='button'
          size='sm'
          variant='secondary'
          disabled={address.trim() === ''}
          pending={enrol.pending}
          pendingLabel={t('renewPending')}
          onClick={() => {
            if (host.state.state === 'not-enrolled') void renew()
            else setConfirming(true)
          }}
        >
          {t('renew')}
        </MutationButton>
      }
    >
      <SettingsField
        label={addDialog('address')}
        description={addDialog('addressDescription')}
        controlId='host-agent-address'
        error={enrol.error?.fieldErrors?.address?.[0]}
      >
        <Input
          id='host-agent-address'
          name='agentAddress'
          maxLength={255}
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          value={address}
          onChange={event => setEdited(event.target.value)}
        />
      </SettingsField>
      {choosesDocker ? (
        <SettingsField
          label={t('docker')}
          description={t('dockerDescription')}
          controlId='host-agent-docker'
        >
          <Checkbox
            id='host-agent-docker'
            checked={docker}
            onCheckedChange={checked => setChosenDocker(checked === true)}
          />
        </SettingsField>
      ) : null}
      {choosesContainers ? (
        <SettingsField
          label={t('containerWorkspaces')}
          description={t('containerWorkspacesDescription')}
          controlId='host-agent-containers'
        >
          <Checkbox
            id='host-agent-containers'
            checked={containerWorkspaces}
            onCheckedChange={checked => setChosenContainers(checked === true)}
          />
        </SettingsField>
      ) : null}
      {enrol.enrolment && !connected ? (
        <SettingsBlock>
          <HostEnrolment
            host={host}
            enrolment={enrol.enrolment}
            replaces={host.state.state !== 'not-enrolled'}
            hadFirewall={hasFirewall}
          />
        </SettingsBlock>
      ) : null}
      <ConfirmMutationDialog
        open={confirming}
        tone='warning'
        title={t('renewTitle', { name: host.name })}
        description={t('renewDescription')}
        confirmLabel={t('renew')}
        pending={enrol.pending}
        pendingLabel={t('renewPending')}
        onConfirm={() => void renew().then(() => setConfirming(false))}
        onOpenChange={setConfirming}
      />
    </SettingsSection>
  )
}

const HostRemoveImpact = ({
  machines,
  virtualMachinesEnabled
}: {
  machines?: readonly VirtualMachineSummary[]
  virtualMachinesEnabled: boolean
}) => {
  const t = useTranslations('virtualMachines.hosts.remove.impact')
  if (!machines)
    return <p className='text-sm text-foreground-muted'>{t(virtualMachinesEnabled ? 'unknown' : 'notListed')}</p>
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

/**
 * Removes a host after its name is typed. `machines` is the live list of the host's machines; `undefined` while its
 * inventory is unavailable.
 */
export const RemoveHostDialog = ({
  host,
  virtualMachinesEnabled = true,
  machines,
  open,
  onOpenChange
}: {
  host: VirtualMachineHost
  virtualMachinesEnabled?: boolean
  machines?: readonly VirtualMachineSummary[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const router = useRouter()
  const queryClient = useQueryClient()
  const { run, pending, failure, clearFailure } = useAction()

  const remove = () =>
    run(async () => {
      unwrapActionResult(await removeHostAction(host.id))
      queryClient.setQueryData<VirtualMachineHost[]>(virtualMachineHostsQueryKey, current =>
        current?.filter(candidate => candidate.id !== host.id)
      )
      onOpenChange(false)
      toast({ title: t('toasts.removed'), variant: 'success' })
      router.replace(pagePath('/admin/hosts'))
    })

  return (
    <ConfirmMutationDialog
      open={open}
      title={t('remove.confirmTitle', { name: host.name })}
      description={t('remove.dialogDescription', { name: host.name })}
      confirmationText={host.name}
      confirmLabel={t('remove.confirm')}
      pending={pending}
      pendingLabel={t('remove.pending')}
      error={failure?.details?.message ?? failure?.message}
      onConfirm={() => void remove()}
      onOpenChange={next => {
        onOpenChange(next)
        if (!next) clearFailure()
      }}
    >
      <HostRemoveImpact
        machines={machines}
        virtualMachinesEnabled={virtualMachinesEnabled}
      />
    </ConfirmMutationDialog>
  )
}

export const HostRemoveSection = ({
  host,
  virtualMachinesEnabled,
  machines
}: {
  host: VirtualMachineHost
  virtualMachinesEnabled: boolean
  machines?: readonly VirtualMachineSummary[]
}) => {
  const t = useTranslations('virtualMachines.hosts.remove')
  const [confirming, setConfirming] = useState(false)

  return (
    <SettingsSection
      title={t('section')}
      tone='danger'
    >
      <SettingsItem
        title={t('title')}
        description={t('description', { name: host.name })}
      >
        <Button
          type='button'
          variant='danger'
          size='sm'
          onClick={() => setConfirming(true)}
        >
          {t('action')}
        </Button>
      </SettingsItem>
      <RemoveHostDialog
        host={host}
        virtualMachinesEnabled={virtualMachinesEnabled}
        machines={machines}
        open={confirming}
        onOpenChange={setConfirming}
      />
    </SettingsSection>
  )
}
