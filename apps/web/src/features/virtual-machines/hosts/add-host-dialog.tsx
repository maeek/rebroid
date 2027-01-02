'use client'

import { useState } from 'react'
import { defaultZoneId } from '@rebroid/core/contracts/zone-values'
import { IconServer2, IconTerminal2 } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FormField } from '@/components/ui/form-field'
import { Hint } from '@/components/ui/hint'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { createHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { defaultAgentAddress } from '@/shared/model/virtual-machines/agent-address'
import { hasOwnZones } from '@/shared/model/zones/zone-access'
import { pagePath } from '@/shared/navigation/path'
import { useZoneDirectory } from '@/shared/ui/zones/use-zone-directory'
import { ZonesSelect } from '@/shared/ui/zones/zones-select'
import { AddHostStepper, type AddedHostKind } from './add-host-stepper'
import { AddSshHostSteps, type SshStep } from './add-ssh-host-steps'
import { AgentCommandBlock, type AgentCommandFormat, type AgentCommands } from './agent-command'
import { agentServicesKey, type AgentServices } from './agent-services'
import { AgentServicesField, useContainersOnHosts } from './agent-services-field'
import { AgentAddressField, HostEnrolmentStep } from './host-dialog-parts'
import { useHostEnrolment } from './host-enrolment'
import { virtualMachineHostsQueryKey } from './host-model'
import type {
  CreateVirtualMachineHostInput,
  VirtualMachineCreatedHost,
  VirtualMachineHost
} from '@/shared/contracts/virtual-machines'

type Draft = {
  kind: AddedHostKind
  name: string
  zoneIds: string[]
  /** Null until the admin edits it, so the field starts with this page's own host name. */
  agentAddress: string | null
  services: AgentServices
  address: string
  port: string
  username: string
  fingerprint: string
}

const emptyDraft: Draft = {
  kind: 'agent',
  name: '',
  zoneIds: [defaultZoneId],
  agentAddress: null,
  services: { virtualMachines: true, docker: false, containerWorkspaces: false },
  address: '',
  port: '22',
  username: '',
  fingerprint: ''
}

const toInput = (draft: Draft, services: AgentServices): CreateVirtualMachineHostInput =>
  draft.kind === 'agent'
    ? {
        kind: 'agent',
        name: draft.name.trim(),
        address: (draft.agentAddress ?? defaultAgentAddress()).trim(),
        ...services,
        zoneIds: draft.zoneIds
      }
    : {
        kind: 'ssh',
        name: draft.name.trim(),
        address: draft.address.trim(),
        // The request has a default for a port that is left out.
        ...(draft.port.trim() ? { port: Number(draft.port) } : {}),
        username: draft.username.trim(),
        ...(draft.fingerprint.trim() ? { hostKeyFingerprint: draft.fingerprint.trim() } : {}),
        zoneIds: draft.zoneIds
      }

/** What of the choice shows nothing in Rebroid until it is turned on there: the key of its hint, or null. */
const turnedOffService = (services: AgentServices, off: { docker: boolean; containers: boolean }) => {
  if (off.docker && services.docker) return 'dockerOff'
  return off.containers && services.containerWorkspaces ? 'containersOff' : null
}

/** The clipboard can refuse, as on a page without HTTPS. The next step shows the command either way. */
const copyCommand = async (command: string) => {
  try {
    await navigator.clipboard.writeText(command)
    return true
  } catch {
    return false
  }
}

const SshFields = ({
  draft,
  fieldError,
  onChange
}: {
  draft: Draft
  fieldError: (field: string) => string | undefined
  onChange: (patch: Partial<Draft>) => void
}) => {
  const t = useTranslations('virtualMachines.hosts.addDialog')
  return (
    <>
      <div className='grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]'>
        <FormField
          layout='vertical'
          label={t('sshAddress')}
          required
          error={fieldError('address')}
        >
          <Input
            name='address'
            required
            autoComplete='off'
            autoCapitalize='none'
            spellCheck={false}
            value={draft.address}
            onChange={event => onChange({ address: event.target.value })}
          />
        </FormField>
        <FormField
          layout='vertical'
          label={t('port')}
          error={fieldError('port') && t('portInvalid')}
        >
          <Input
            name='port'
            type='number'
            inputMode='numeric'
            min={1}
            max={65_535}
            placeholder={emptyDraft.port}
            value={draft.port}
            onChange={event => onChange({ port: event.target.value })}
          />
        </FormField>
      </div>
      <FormField
        layout='vertical'
        label={t('username')}
        required
        error={fieldError('username')}
      >
        <Input
          name='username'
          required
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          value={draft.username}
          onChange={event => onChange({ username: event.target.value })}
        />
      </FormField>
      <Disclosure className='grid gap-4'>
        <DisclosureSummary className='flex items-center gap-2 text-sm font-medium'>
          <DisclosureChevron direction='right' />
          {t('advanced')}
        </DisclosureSummary>
        <div className='grid min-w-0 gap-4 pt-4'>
          <FormField
            layout='vertical'
            label={t('fingerprint')}
            description={t('fingerprintDescription')}
            error={fieldError('hostKeyFingerprint')}
          >
            <Input
              name='hostKeyFingerprint'
              autoComplete='off'
              autoCapitalize='none'
              spellCheck={false}
              className='font-mono'
              value={draft.fingerprint}
              onChange={event => onChange({ fingerprint: event.target.value })}
            />
          </FormField>
        </div>
      </Disclosure>
    </>
  )
}

/**
 * The connection and its details first, which saves the host. Then what the admin does on the host: run the agent's
 * command, or authorize the SSH key. Each follows the host's state until it is connected. Closing drops the command.
 */
export const AddHostDialog = ({
  open,
  hosts,
  commands,
  dockerEnabled,
  dockerTurnedOff = false,
  virtualMachinesEnabled = true,
  onOpenChange,
  initial
}: {
  open: boolean
  hosts: VirtualMachineHost[]
  /** How to start an agent, without a token. Undefined while it is read, null when it could not be. */
  commands: AgentCommands | null | undefined
  dockerEnabled: boolean
  /** Whether Docker has to be turned on before the agent shows its own. */
  dockerTurnedOff?: boolean
  /** Off, Docker is all a host is for: its agent serves it, and SSH, which reaches libvirt only, is no choice. */
  virtualMachinesEnabled?: boolean
  onOpenChange: (open: boolean) => void
  /** Opens with a connection chosen or with a host already added, for previews. */
  initial?: { kind: AddedHostKind; created?: VirtualMachineCreatedHost; step?: SshStep }
}) => {
  const t = useTranslations('virtualMachines.hosts.addDialog')
  const agent = useTranslations('virtualMachines.hosts.agent')
  const kinds = useTranslations('virtualMachines.hosts.kind')
  const tZones = useTranslations('zones')
  const zones = useZoneDirectory()?.zones
  const queryClient = useQueryClient()
  const router = useRouter()
  const [draft, setDraft] = useState<Draft>({ ...emptyDraft, kind: initial?.kind ?? emptyDraft.kind })
  const [format, setFormat] = useState<AgentCommandFormat>('command')
  const { run, pending, failure, clearFailure } = useAction()
  const [created, setCreated] = useState<VirtualMachineCreatedHost | null>(initial?.created ?? null)
  const enrol = useHostEnrolment(initial?.created?.enrolment ?? undefined)
  const containers = useContainersOnHosts()
  const choosesServices = dockerEnabled && (virtualMachinesEnabled || containers.offered)
  // With virtual machines off, the agent keeps libvirt for when they are turned on.
  const services: AgentServices =
    dockerEnabled && virtualMachinesEnabled
      ? draft.services
      : { ...draft.services, virtualMachines: true, docker: dockerEnabled }
  const turnedOff = turnedOffService(services, { docker: dockerTurnedOff, containers: containers.turnedOff })
  const input = toInput(draft, services)
  const complete = input.kind === 'agent' ? services.virtualMachines || services.docker : input.username !== ''
  const ready = input.name !== '' && input.address !== '' && complete
  // Nothing chosen has no command.
  const command = commands ? (commands[agentServicesKey(services)] ?? null) : commands

  const change = (patch: Partial<Draft>) => setDraft(current => ({ ...current, ...patch }))
  const submit = async () => {
    if (!ready) return
    await run(async () => {
      const added = unwrapActionResult(await createHostAction(input))
      const { host, enrolment } = added
      if (enrolment) enrol.open(enrolment)
      const copied = enrolment ? await copyCommand(enrolment[format]) : false
      setCreated(added)
      await queryClient.invalidateQueries({ queryKey: virtualMachineHostsQueryKey })
      // The shell knows the colour and the page of every agent.
      router.refresh()
      toast({
        title: t('toastCreated', { name: host.name }),
        description: copied ? t('toastCopied') : undefined,
        variant: 'success'
      })
    })
  }

  const fieldError = (field: string) => failure?.details?.fieldErrors?.[field]?.[0]
  const general = failure && !failure.details?.fieldErrors ? failure : null
  const host = created ? (hosts.find(candidate => candidate.id === created.host.id) ?? created.host) : null
  const close = () => onOpenChange(false)
  const openHost = () => {
    onOpenChange(false)
    if (host) router.push(pagePath('/admin/hosts/[hostId]', { hostId: host.id }))
  }

  let content = (
    <>
      <AddHostStepper
        kind={draft.kind}
        current='details'
      />
      <DialogHeader>
        <ResponsiveDialogTitle className='pe-8'>{t('title')}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
      </DialogHeader>
      <form
        className='grid min-w-0 gap-4'
        onSubmit={event => {
          event.preventDefault()
          void submit()
        }}
      >
        <fieldset
          disabled={pending}
          className='grid min-w-0 gap-4'
        >
          {virtualMachinesEnabled ? (
            <div className='grid min-w-0 gap-1.5'>
              <p
                aria-hidden='true'
                className='text-sm font-medium'
              >
                {t('connection')}
              </p>
              <ChoiceTiles<AddedHostKind>
                label={t('connection')}
                disabled={pending}
                value={draft.kind}
                onValueChange={kind => {
                  clearFailure()
                  change({ kind })
                }}
                className='sm:grid-cols-2'
                options={[
                  { value: 'agent', title: kinds('agent'), detail: t('agentDescription'), leading: <IconServer2 /> },
                  {
                    value: 'ssh',
                    title: kinds('ssh'),
                    detail: t('sshDescription'),
                    leading: <IconTerminal2 />,
                    badge: <Badge variant='warning'>{t('notRecommended')}</Badge>
                  }
                ]}
              />
            </div>
          ) : null}
          {choosesServices ? (
            <AgentServicesField
              overSsh={draft.kind === 'ssh'}
              value={draft.kind === 'ssh' ? emptyDraft.services : services}
              virtualMachinesEnabled={virtualMachinesEnabled}
              onChange={next => change({ services: next })}
            />
          ) : null}
          {turnedOff && draft.kind === 'agent' ? (
            <Hint
              live
              tone='warning'
            >
              {t.rich(`services.${turnedOff}`, {
                link: chunks => (
                  <Link
                    href={pagePath('/admin/system/features')}
                    className='text-primary underline-offset-4 hover:underline'
                  >
                    {chunks}
                  </Link>
                )
              })}
            </Hint>
          ) : null}
          <FormField
            layout='vertical'
            label={t('name')}
            required
            error={fieldError('name')}
          >
            <Input
              name='name'
              required
              maxLength={80}
              autoComplete='off'
              value={draft.name}
              onChange={event => change({ name: event.target.value })}
            />
          </FormField>
          {zones && hasOwnZones(zones) ? (
            <FormField
              layout='vertical'
              label={tZones('title')}
              description={
                draft.zoneIds.length === 0 ? tZones('placement.none.hosts') : tZones('placement.about.hosts')
              }
            >
              <ZonesSelect
                zones={zones}
                value={draft.zoneIds}
                disabled={pending}
                onChange={zoneIds => change({ zoneIds })}
              />
            </FormField>
          ) : null}
          {draft.kind === 'agent' ? (
            <>
              <AgentAddressField
                value={draft.agentAddress ?? defaultAgentAddress()}
                error={fieldError('address')}
                onChange={agentAddress => change({ agentAddress })}
              />
              {command === undefined ? <Skeleton className='h-48 rounded-panel' /> : null}
              {command ? (
                <AgentCommandBlock
                  commands={command}
                  format={format}
                  onFormatChange={setFormat}
                  note={t('commandPreview')}
                />
              ) : null}
            </>
          ) : (
            <SshFields
              draft={draft}
              fieldError={fieldError}
              onChange={change}
            />
          )}
        </fieldset>
        {general ? (
          <Notice
            tone='danger'
            title={general.details?.message ?? general.message}
            requestId={general.requestId}
          />
        ) : null}
        <DialogActions
          onCancel={close}
          cancelDisabled={pending}
          disabled={!ready}
          pending={pending}
          pendingLabel={t('pending')}
          submitLabel={draft.kind === 'agent' ? t('submitAndCopy') : t('submit')}
        />
      </form>
    </>
  )
  if (host && created?.publicKey)
    content = (
      <AddSshHostSteps
        host={host}
        publicKey={created.publicKey}
        initialStep={initial?.step}
        onClose={close}
        onDone={openHost}
      />
    )
  else if (host)
    content = (
      <>
        <AddHostStepper
          kind='agent'
          current='agent'
        />
        <DialogHeader>
          <ResponsiveDialogTitle className='min-w-0 pe-8 [overflow-wrap:anywhere]'>
            {t('agentTitle', { name: host.name })}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>{agent('description')}</ResponsiveDialogDescription>
        </DialogHeader>
        <HostEnrolmentStep
          host={host}
          enrol={enrol}
          address={input.address}
          services={services}
          format={format}
          onClose={close}
          onDone={openHost}
        />
      </>
    )

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (next) return
        setDraft(emptyDraft)
        setFormat('command')
        clearFailure()
        setCreated(null)
        enrol.clear()
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-2xl'
        drawerClassName='max-h-[92dvh]'
      >
        <ResponsiveDialogBody>{content}</ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
