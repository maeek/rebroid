'use client'

import { Fragment, type ReactNode } from 'react'
import { IconDatabase, IconDeviceDesktop, IconNetwork } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { cn } from '@/lib/utils'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { noHardwareLinks, type MachineHardwareLinks } from './hardware-links'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'

type Machine = VirtualMachineDetailRead['machine']
type Disk = NonNullable<Machine['disks']>[number]
type NetworkInterface = NonNullable<Machine['interfaces']>[number]
type Graphics = NonNullable<Machine['graphics']>[number]

const Muted = ({ children }: { children: ReactNode }) => <span className='text-foreground-muted'>{children}</span>

const Empty = ({ children }: { children: string }) => <p className='text-sm text-foreground-muted'>{children}</p>

type HardwareGroupProps = { title: string; icon: ReactNode; count: number; empty: string; children: ReactNode }

/** One kind of device: a heading with its count, then a card per device, or a line saying there are none. */
const HardwareGroup = ({ title, icon, count, empty, children }: HardwareGroupProps) => (
  <Section
    surface='plain'
    headingLevel={3}
    headingSpacing='compact'
    title={
      <span className='inline-flex items-center gap-2'>
        <span
          aria-hidden
          className='text-foreground-muted [&_svg]:size-4'
        >
          {icon}
        </span>
        {title}
        <Badge>{count}</Badge>
      </span>
    }
  >
    {count === 0 ? <Empty>{empty}</Empty> : <ul className='grid gap-3 lg:grid-cols-2 2xl:grid-cols-3'>{children}</ul>}
  </Section>
)

/** A device: its name and chips on top, key facts below. */
const DeviceCard = ({
  title,
  code = false,
  chips,
  fields
}: {
  title: string
  code?: boolean
  chips: (ReactNode | null)[]
  fields: DetailField[]
}) => (
  <li className='grid min-w-0 content-start gap-3 rounded-control border border-surface-border/60 bg-surface-band/30 p-3 touch:p-4'>
    <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5'>
      <span className={cn('min-w-0 text-sm font-medium [overflow-wrap:anywhere]', code && 'font-mono')}>{title}</span>
      {chips.filter(Boolean).map((chip, index) => (
        <Fragment key={index}>{chip}</Fragment>
      ))}
    </div>
    {fields.length > 0 ? (
      <DetailFields
        compact
        fields={fields}
      />
    ) : null}
  </li>
)

const diskSourceText = (disk: Disk) => {
  const { source } = disk
  if (!source) return null
  const named = [
    source.path,
    source.pool && source.volume ? `${source.pool}/${source.volume}` : source.volume,
    source.name
  ]
  return named.find(value => typeof value === 'string' && value !== '') ?? source.kind
}

const linkedText = (href: string | undefined, text: string): ReactNode =>
  href ? (
    <Link
      href={href}
      className='text-foreground underline-offset-2 hover:underline focus-visible:underline'
    >
      {text}
    </Link>
  ) : (
    text
  )

const attachmentTarget = (attachment: NetworkInterface['attachment']) =>
  attachment.network ?? attachment.bridge ?? attachment.device ?? attachment.type ?? null

/**
 * Slots that let a caller replace how a value is drawn, such as to link a disk's volume or an interface's network.
 * Each receives the plain text it would otherwise show.
 */
export type HardwareSlots = {
  renderDiskSource?: (disk: Disk, text: string) => ReactNode
  renderAttachmentTarget?: (attachment: NetworkInterface['attachment'], name: string) => ReactNode
}

/** Disks, network interfaces and graphics. Without the permission to view backend details the hardware is absent. */
export const HardwareSection = ({
  machine,
  links = noHardwareLinks,
  renderDiskSource,
  renderAttachmentTarget
}: {
  machine: Machine
  /** Where disks and networks open for administrators; without a match the text stays plain. */
  links?: MachineHardwareLinks
} & HardwareSlots) => {
  const t = useTranslations('virtualMachines.admin.machine')
  const tHardware = useTranslations('virtualMachines.admin.machine.hardware')
  const { disks, interfaces, graphics } = machine
  if (!disks || !interfaces || !graphics) {
    return (
      <Section
        surface='panel'
        title={t('sections.hardware')}
      >
        <Notice
          tone='info'
          title={tHardware('hidden')}
        />
      </Section>
    )
  }
  const listenFields = (listen: Graphics['listen']): DetailField[] => {
    const fields: DetailField[] = []
    if (listen.address) fields.push({ label: tHardware('field.address'), value: listen.address, code: true })
    if (listen.port) fields.push({ label: tHardware('field.port'), value: String(listen.port), code: true })
    if (listen.path) fields.push({ label: tHardware('field.socket'), value: listen.path, code: true, fullWidth: true })
    if (listen.network) fields.push({ label: tHardware('field.network'), value: listen.network, code: true })
    return fields
  }
  return (
    <Section
      surface='panel'
      title={t('sections.hardware')}
    >
      <div className='grid gap-6'>
        <HardwareGroup
          title={tHardware('disks')}
          icon={<IconDatabase />}
          count={disks.length}
          empty={tHardware('noDisks')}
        >
          {disks.map(disk => {
            const text = diskSourceText(disk)
            return (
              <DeviceCard
                key={disk.target}
                title={disk.target}
                code
                chips={[
                  <Badge key='device'>{tHardware(`device.${disk.device}`)}</Badge>,
                  disk.bus ? (
                    <Badge
                      key='bus'
                      variant='outline'
                    >
                      {tHardware('bus', { bus: disk.bus })}
                    </Badge>
                  ) : null,
                  disk.source ? (
                    <Badge
                      key='kind'
                      variant='outline'
                    >
                      {tHardware(`sourceKind.${disk.source.kind}`)}
                    </Badge>
                  ) : null
                ]}
                fields={[
                  {
                    label: tHardware('field.source'),
                    value: text === null ? tHardware('sourceNone') : (renderDiskSource?.(disk, text) ?? linkedText(links.disks[disk.target]?.href, text)),
                    copyValue: text ?? undefined,
                    code: text !== null,
                    fullWidth: true
                  }
                ]}
              />
            )
          })}
        </HardwareGroup>
        <HardwareGroup
          title={tHardware('interfaces')}
          icon={<IconNetwork />}
          count={interfaces.length}
          empty={tHardware('noInterfaces')}
        >
          {interfaces.map(device => {
            const name = attachmentTarget(device.attachment)
            return (
              <DeviceCard
                key={device.mac}
                title={device.mac}
                code
                chips={[
                  device.model ? <Badge key='model'>{device.model}</Badge> : null,
                  <Badge
                    key='attachment'
                    variant='info'
                  >
                    {tHardware(`attachmentKind.${device.attachment.kind}`)}
                  </Badge>
                ]}
                fields={[
                  {
                    label: tHardware('field.connectedTo'),
                    value: name === null ? null : (renderAttachmentTarget?.(device.attachment, name) ??
                        linkedText(device.attachment.kind === 'network' ? links.networks[name] : undefined, name)),
                    code: name !== null,
                    fullWidth: true
                  }
                ]}
              />
            )
          })}
        </HardwareGroup>
        <HardwareGroup
          title={tHardware('graphics')}
          icon={<IconDeviceDesktop />}
          count={graphics.length}
          empty={tHardware('noGraphics')}
        >
          {graphics.map((device, index) => (
            <DeviceCard
              key={`${device.type}-${index}`}
              title={device.type.toUpperCase()}
              chips={[<Badge key='listen'>{tHardware(`listenKind.${device.listen.kind}`)}</Badge>]}
              fields={listenFields(device.listen)}
            />
          ))}
        </HardwareGroup>
      </div>
    </Section>
  )
}
