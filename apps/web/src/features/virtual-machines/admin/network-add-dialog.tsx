'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DialogActions } from '@/components/ui/dialog-actions'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { createVirtualMachineNetworkAction } from '@/server/orchestrator/virtual-machines/actions/network-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import {
  emptyNetworkDraft,
  networkDraftInput,
  networkDraftProblems,
  type NetworkDraft,
  type NetworkDraftField
} from '@/shared/model/virtual-machines/network-definition'
import { HostName } from '@/shared/ui/host-name'
import { networkHref } from './network-model'
import type { HostRead } from './inventory-model'
import type { VirtualMachineNetworkList } from '@/shared/contracts/virtual-machines'

type NetworkAddProps = {
  /** The hosts that answered, with the networks each holds. Only these can take a new network. */
  hosts: readonly HostRead<VirtualMachineNetworkList>[]
  /** The host to add to when the dialog opens. */
  initialHost?: string
  onOpenChange: (open: boolean) => void
  /** Takes the new network in place of opening its page, as the new machine form does. */
  onCreated?: (network: { name: string }) => void
}

const NetworkAddForm = ({ hosts, initialHost, onOpenChange, onCreated }: NetworkAddProps) => {
  const t = useTranslations('virtualMachines.admin.networks.add')
  const router = useRouter()
  const choices = useMemo(() => hosts.filter(host => host.list?.host.available), [hosts])
  const [draft, setDraft] = useState<NetworkDraft>(emptyNetworkDraft)
  const [hostChoice, setHostChoice] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const { run, pending, failure } = useAction()
  const set = (patch: Partial<NetworkDraft>) => setDraft(current => ({ ...current, ...patch }))

  const hostId =
    choices.find(host => host.hostId === hostChoice)?.hostId ??
    choices.find(host => host.hostId === initialHost)?.hostId ??
    choices[0]?.hostId
  const takenNames = useMemo(
    () => new Set(choices.find(host => host.hostId === hostId)?.list?.networks.map(network => network.name)),
    [choices, hostId]
  )
  const problems = networkDraftProblems(draft, takenNames)

  const problemOf = (field: NetworkDraftField) => {
    const problem = problems.find(candidate => candidate.field === field)
    if (!problem) return undefined
    // An untouched form does not shout about required fields.
    if (!submitted && problem.reason === 'required') return undefined
    return t(`problems.${field}.${problem.reason}` as never)
  }

  const submit = async () => {
    setSubmitted(true)
    if (!hostId || problems.length > 0) return
    await run(async () => {
      const { network, incomplete } = unwrapActionResult(
        await createVirtualMachineNetworkAction({ hostId, ...networkDraftInput(draft) })
      )
      onOpenChange(false)
      toast({
        title: t('created', { name: network.name }),
        description: incomplete.length > 0 ? t('incomplete') : undefined,
        variant: incomplete.length > 0 ? 'warning' : 'success'
      })
      if (onCreated) {
        onCreated(network)
        return
      }
      router.push(networkHref(network))
      router.refresh()
    })
  }

  if (choices.length === 0)
    return (
      <>
        <Notice
          tone='info'
          title={t('noHost')}
        />
        <DialogActions />
      </>
    )
  return (
    <DialogForm
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      pending={pending}
      failure={failure}
      onSubmit={() => void submit()}
    >
      {choices.length > 1 ? (
        <FormField
          layout='vertical'
          label={t('host')}
        >
          <Select
            value={hostId}
            onValueChange={setHostChoice}
          >
            <SelectTrigger className='w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {choices.map(host => (
                <SelectItem
                  key={host.hostId}
                  value={host.hostId}
                >
                  <HostName
                    hostId={host.hostId}
                    name={host.name}
                  />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      ) : null}
      <FormField
        layout='vertical'
        label={t('name')}
        required
        error={problemOf('name')}
      >
        <Input
          name='name'
          maxLength={63}
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          value={draft.name}
          onChange={event => set({ name: event.target.value })}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('forward')}
        description={t(`forwardDescription.${draft.forward}`)}
      >
        <SegmentedControl
          aria-label={t('forward')}
          value={draft.forward}
          onValueChange={forward => set({ forward })}
          options={[
            { value: 'nat', label: t('forwardOptions.nat') },
            { value: 'isolated', label: t('forwardOptions.isolated') }
          ]}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('bridge')}
        description={t('bridgeDescription')}
        error={problemOf('bridge')}
      >
        <Input
          name='bridge'
          maxLength={15}
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          className='font-mono'
          value={draft.bridge}
          onChange={event => set({ bridge: event.target.value })}
        />
      </FormField>
      <div className='grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]'>
        <FormField
          layout='vertical'
          label={t('address')}
          description={t('addressDescription')}
          required
          error={problemOf('address')}
        >
          <Input
            name='address'
            inputMode='decimal'
            placeholder='192.168.50.1'
            autoComplete='off'
            spellCheck={false}
            className='font-mono'
            value={draft.address}
            onChange={event => set({ address: event.target.value })}
          />
        </FormField>
        <FormField
          layout='vertical'
          label={t('prefix')}
          required
          error={problemOf('prefix')}
        >
          <Input
            name='prefix'
            type='number'
            inputMode='numeric'
            min={8}
            max={30}
            value={draft.prefix}
            onChange={event => set({ prefix: event.target.value })}
          />
        </FormField>
      </div>
      <FormField
        layout='vertical'
        label={t('dhcp')}
        description={t('dhcpDescription')}
        error={problemOf('dhcp')}
      >
        <div className='grid min-w-0 gap-2 sm:grid-cols-2'>
          <Input
            name='dhcpStart'
            aria-label={t('dhcpStart')}
            placeholder='192.168.50.100'
            autoComplete='off'
            spellCheck={false}
            className='font-mono'
            value={draft.dhcpStart}
            onChange={event => set({ dhcpStart: event.target.value })}
          />
          <Input
            name='dhcpEnd'
            aria-label={t('dhcpEnd')}
            placeholder='192.168.50.200'
            autoComplete='off'
            spellCheck={false}
            className='font-mono'
            value={draft.dhcpEnd}
            onChange={event => set({ dhcpEnd: event.target.value })}
          />
        </div>
      </FormField>
      <FormField
        layout='horizontal'
        label={t('autostart')}
        description={t('autostartDescription')}
      >
        <Switch
          checked={draft.autostart}
          onCheckedChange={autostart => set({ autostart })}
        />
      </FormField>
      <FormField
        layout='horizontal'
        label={t('startNow')}
        description={t('startNowDescription')}
      >
        <Switch
          checked={draft.start}
          onCheckedChange={start => set({ start })}
        />
      </FormField>
    </DialogForm>
  )
}

/**
 * Adds a NAT or isolated network to a host: its name, bridge, IPv4 address and prefix, an optional DHCP range, and
 * whether it autostarts and starts now. The form checks what the orchestrator checks, and a refusal from the host
 * shows as one safe message.
 */
export const NetworkAddDialog = ({ open, ...form }: NetworkAddProps & { open: boolean }) => {
  const t = useTranslations('virtualMachines.admin.networks.add')
  return (
    <FormDialog
      open={open}
      onOpenChange={form.onOpenChange}
      title={t('title')}
      description={t('description')}
      size='xl'
    >
      <NetworkAddForm {...form} />
    </FormDialog>
  )
}
