'use client'

import { useState, type ReactNode } from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { IconNetwork, IconNetworkOff, IconPlus, IconTopologyBus } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { controlHoverClassName, controlSurfaceClassName, focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { networkChoice } from './recipe-draft'
import type { VirtualMachineCreationOptions } from '@/shared/contracts/virtual-machines'

type Network = VirtualMachineCreationOptions['networks'][number]

const bridgeValue = 'bridge'
const noneValue = 'none'

/** The dialog's content area: the drawer has no padding of its own and scrolls inside. */
const Body = ({ children }: { children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-5', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

/** One fact about a network, as a label over its value. */
const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <span className='grid min-w-0 gap-0.5'>
    <span className='text-[0.6875rem] leading-4 font-medium tracking-wide text-foreground-muted uppercase'>
      {label}
    </span>
    <span className='truncate font-mono text-xs leading-5 text-foreground'>{children}</span>
  </span>
)

const Row = ({
  value,
  icon,
  tone,
  title,
  status,
  detail,
  children
}: {
  value: string
  icon: ReactNode
  tone: 'success' | 'warning' | 'neutral'
  title: string
  status?: ReactNode
  detail: ReactNode
  children?: ReactNode
}) => (
  <Radio.Root
    value={value}
    className={cn(
      controlSurfaceClassName,
      controlHoverClassName,
      focusRingClassName,
      'grid min-w-0 cursor-pointer gap-3 rounded-control p-3.5 text-start motion-safe:transition-[background-color,border-color,box-shadow]',
      'data-[checked]:border-primary/70 data-[checked]:bg-primary/10 data-[checked]:inset-ring data-[checked]:inset-ring-primary/35'
    )}
  >
    <span className='flex min-w-0 items-center gap-3'>
      <span
        aria-hidden='true'
        className={cn(
          'grid size-9 shrink-0 place-items-center rounded-control [&_svg]:size-[1.125rem]',
          tone === 'success' && 'bg-success/12 text-success',
          tone === 'warning' && 'bg-warning/14 text-warning',
          tone === 'neutral' && 'bg-surface-band text-foreground-muted'
        )}
      >
        {icon}
      </span>
      <span className='grid min-w-0 flex-1 gap-0.5'>
        <span className='flex min-w-0 items-center gap-3'>
          <span className='truncate text-sm font-medium'>{title}</span>
          {status}
        </span>
        <span className='truncate text-xs text-foreground-muted'>{detail}</span>
      </span>
    </span>
    {children}
  </Radio.Root>
)

/**
 * Chooses what the machine's network card connects to: each libvirt network on the host with its mode, subnet, address
 * range and bridge device, the host's own bridge, or no card. Administrators can add a network from here, or open the
 * networks page.
 */
export const NetworkChooserDialog = ({
  open,
  options,
  value,
  onOpenChange,
  onChoose,
  onAddNetwork
}: {
  open: boolean
  options: VirtualMachineCreationOptions
  /** The draft's network: `network:<name>`, `bridge:<name>` or null. */
  value: string | null
  onOpenChange: (open: boolean) => void
  onChoose: (network: string | null) => void
  onAddNetwork: () => void
}) => {
  const t = useTranslations('virtualMachines.provisioning.network')
  const current = networkChoice(value)
  const [selected, setSelected] = useState(() => (current?.kind === 'bridge' ? bridgeValue : (value ?? noneValue)))
  const [bridgeName, setBridgeName] = useState(current?.kind === 'bridge' ? current.name : 'br0')
  const bridgeNameValid = /^[A-Za-z0-9_.:-]{1,15}$/.test(bridgeName.trim())

  const submit = () => {
    if (selected === noneValue) onChoose(null)
    else if (selected === bridgeValue) onChoose(`bridge:${bridgeName.trim()}`)
    else onChoose(selected)
    onOpenChange(false)
  }

  const describe = (network: Network) => {
    const range = network.ipRanges.find(item => item.family === 'ipv4')
    const dhcp = range?.dhcpRanges[0]
    return {
      mode: network.forward ? t(`forward.${network.forward}`) : t('forward.isolated'),
      subnet: range && range.prefix !== null ? `${range.address}/${range.prefix}` : null,
      dhcp: dhcp ? `${dhcp.start} – ${dhcp.end}` : null
    }
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <ResponsiveDialogContent dialogClassName='sm:max-w-2xl'>
        <DialogHeader>
          <ResponsiveDialogTitle>{t('dialog.title')}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {t('dialog.description', { host: options.host.name })}
          </ResponsiveDialogDescription>
        </DialogHeader>
        <Body>
          <RadioGroup
            aria-label={t('dialog.title')}
            value={selected}
            onValueChange={(next: string) => setSelected(next)}
            className='grid max-h-[min(28rem,60vh)] gap-2.5 overflow-y-auto p-px'
          >
            {options.networks.map(network => {
              const facts = describe(network)
              const active = network.state === 'active'
              return (
                <Row
                  key={network.uuid}
                  value={`network:${network.name}`}
                  icon={<IconNetwork />}
                  tone={active ? 'success' : 'warning'}
                  title={network.name}
                  status={
                    <DataGridStatus
                      tone={active ? 'success' : 'warning'}
                      className='shrink-0 text-xs'
                    >
                      {t(`states.${network.state}`)}
                    </DataGridStatus>
                  }
                  detail={network.autostart ? t('dialog.autostart', { mode: facts.mode }) : facts.mode}
                >
                  <span className='grid grid-cols-2 gap-x-4 gap-y-2 ps-12 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,0.8fr)]'>
                    <Fact label={t('dialog.subnet')}>{facts.subnet ?? '—'}</Fact>
                    <Fact label={t('dialog.dhcp')}>{facts.dhcp ?? t('dialog.noDhcp')}</Fact>
                    <Fact label={t('dialog.device')}>{network.bridge ?? '—'}</Fact>
                  </span>
                </Row>
              )
            })}
            <Row
              value={bridgeValue}
              icon={<IconTopologyBus />}
              tone='neutral'
              title={t('bridge')}
              detail={t('dialog.bridgeDetail')}
            />
            <Row
              value={noneValue}
              icon={<IconNetworkOff />}
              tone='neutral'
              title={t('none')}
              detail={t('noneDescription')}
            />
          </RadioGroup>
          {selected === bridgeValue ? (
            <FormField
              layout='vertical'
              label={t('bridgeName')}
              error={bridgeNameValid ? undefined : t('dialog.bridgeNameInvalid')}
            >
              <Input
                value={bridgeName}
                maxLength={15}
                className='font-mono'
                aria-invalid={bridgeNameValid ? undefined : true}
                onChange={event => setBridgeName(event.target.value)}
              />
            </FormField>
          ) : null}
          <DialogActions
            leading={
              <div className='flex flex-wrap items-center gap-2 sm:me-auto'>
                <Button
                  type='button'
                  variant='secondary'
                  onClick={onAddNetwork}
                >
                  <IconPlus aria-hidden />
                  {t('add')}
                </Button>
                <Button
                  variant='ghost'
                  asChild
                >
                  <Link href={pagePath('/admin/virtual-machines/networks')}>{t('manage')}</Link>
                </Button>
              </div>
            }
            onCancel={() => onOpenChange(false)}
            disabled={selected === bridgeValue && !bridgeNameValid}
            submitLabel={t('dialog.submit')}
            onSubmit={submit}
          />
        </Body>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
