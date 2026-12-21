'use client'

import { useId, useState } from 'react'
import { IconNetwork, IconNetworkOff, IconTopologyBus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ChoiceCard } from '@/shared/ui/choice-card'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { NetworkAddDialog } from '../admin/network-add-dialog'
import { formGridClassName } from './form-grid'
import { NetworkChooserDialog } from './network-chooser-dialog'
import { networkChoice, type RecipeDraft } from './recipe-draft'
import { useRefreshCreationOptions } from './use-creation-options'
import type { VirtualMachineCreationOptions } from '@/shared/contracts/virtual-machines'

type Network = VirtualMachineCreationOptions['networks'][number]

const ipv4Range = (network: Network | undefined) =>
  network?.ipRanges.find(range => range.family === 'ipv4' && range.prefix !== null)

/** The first and last address the network hands out, as "from – to", or null without a DHCP range. */
const dhcpSpan = (network: Network | undefined) => {
  const range = ipv4Range(network)?.dhcpRanges[0]
  return range ? `${range.start} – ${range.end}` : null
}

/**
 * The machine's network as a card, the way a device's gateway is chosen: what it is connected to and how, with a
 * Change menu. A libvirt network that hands out addresses can keep one fixed address for this machine.
 * Administrators can add a network from the menu; the new network is chosen at once.
 */
export const NetworkPicker = ({
  draft,
  options,
  forTemplate,
  problems,
  onChange
}: {
  draft: RecipeDraft
  options: VirtualMachineCreationOptions
  forTemplate: boolean
  /** What is wrong with the fixed address and with the MAC address, as shown under each. */
  problems: { address?: string; mac?: string }
  onChange: (draft: RecipeDraft) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning.network')
  const refreshOptions = useRefreshCreationOptions()
  const [adding, setAdding] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const id = useId()
  const choice = networkChoice(draft.network)
  const network = choice?.kind === 'network' ? options.networks.find(item => item.name === choice.name) : undefined
  const range = ipv4Range(network)
  const span = dhcpSpan(network)
  const choose = (next: string | null) => {
    if (next !== draft.network) onChange({ ...draft, network: next, fixedIp: null })
  }

  const menu = (
    <Button
      type='button'
      variant='secondary'
      size='sm'
      aria-label={t('changeLabel')}
      onClick={() => setChoosing(true)}
    >
      {t('change')}
    </Button>
  )

  let card = (
    <ChoiceCard
      dashed
      icon={<IconNetworkOff aria-hidden />}
      title={t('none')}
      description={t('noneDescription')}
      action={menu}
    />
  )
  if (choice?.kind === 'bridge') {
    card = (
      <ChoiceCard
        icon={<IconTopologyBus aria-hidden />}
        title={t('bridge')}
        description={t('bridgeDescription', { name: choice.name || '—' })}
        action={menu}
      />
    )
  } else if (choice) {
    const active = network?.state === 'active'
    const facts = [
      network?.forward ? t(`forward.${network.forward}`) : null,
      range ? `${range.address}/${range.prefix}` : null,
      span ? t('dhcp', { span }) : null
    ].filter(Boolean)
    card = (
      <ChoiceCard
        tone={active ? 'success' : 'warning'}
        icon={<IconNetwork aria-hidden />}
        title={
          <>
            <span className='min-w-0 truncate'>{choice.name}</span>
            <DataGridStatus
              tone={active ? 'success' : 'warning'}
              className='text-xs font-normal'
            >
              {t(`states.${network?.state ?? 'inactive'}`)}
            </DataGridStatus>
          </>
        }
        description={active ? facts.join(' · ') || t('noFacts') : t('inactiveDescription')}
        action={menu}
      />
    )
  }

  const canFix = !forTemplate && choice?.kind === 'network' && span !== null
  return (
    <div className='grid gap-5'>
      {card}
      {forTemplate || choice?.kind !== 'network' ? null : (
        <div className={formGridClassName}>
          <div className='flex min-w-0 items-start justify-between gap-4 py-1'>
            <label
              htmlFor={`${id}-fixed`}
              className='grid min-w-0 gap-0.5'
            >
              <span className='text-sm font-medium'>{t('fixedIp')}</span>
              <span className='text-xs text-foreground-muted'>
                {canFix ? t('fixedIpDescription') : t('fixedIpUnavailable')}
              </span>
            </label>
            <Switch
              id={`${id}-fixed`}
              checked={draft.fixedIp !== null}
              disabled={!canFix}
              onCheckedChange={on => onChange({ ...draft, fixedIp: on ? '' : null, mac: on ? draft.mac : '' })}
            />
          </div>
          {draft.fixedIp !== null && canFix ? (
            <>
              <FormField
                layout='vertical'
                label={t('address')}
                className='md:col-start-1'
                error={draft.fixedIp.trim() ? problems.address : undefined}
              >
                <Input
                  value={draft.fixedIp}
                  inputMode='decimal'
                  placeholder={range?.address.replace(/\.\d+$/, '.50')}
                  aria-invalid={draft.fixedIp.trim() && problems.address ? true : undefined}
                  className='font-mono'
                  onChange={event => onChange({ ...draft, fixedIp: event.target.value })}
                />
              </FormField>
              <FormField
                layout='vertical'
                label={t('mac')}
                error={problems.mac}
              >
                <Input
                  value={draft.mac}
                  aria-invalid={problems.mac ? true : undefined}
                  placeholder={t('macPlaceholder')}
                  className='font-mono'
                  onChange={event => onChange({ ...draft, mac: event.target.value })}
                />
              </FormField>
            </>
          ) : null}
        </div>
      )}
      {choosing ? (
        <NetworkChooserDialog
          open
          options={options}
          value={draft.network}
          onOpenChange={setChoosing}
          onChoose={choose}
          onAddNetwork={() => {
            setChoosing(false)
            setAdding(true)
          }}
        />
      ) : null}
      <NetworkAddDialog
        open={adding}
        onOpenChange={setAdding}
        hosts={[
          {
            hostId: options.host.hostId,
            name: options.host.name,
            list: { host: options.host, networks: options.networks }
          }
        ]}
        initialHost={options.host.hostId}
        onCreated={created => {
          void refreshOptions(options.host.hostId).then(() =>
            onChange({ ...draft, network: `network:${created.name}`, fixedIp: null })
          )
        }}
      />
    </div>
  )
}
