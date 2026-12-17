'use client'

import { Fragment, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import type { VirtualMachineConsoleInfo, VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'

type Machine = VirtualMachineDetailRead['machine']
type Disk = NonNullable<Machine['disks']>[number]
type NetworkInterface = NonNullable<Machine['interfaces']>[number]
type Graphics = NonNullable<Machine['graphics']>[number]

const Muted = ({ children }: { children: ReactNode }) => <span className='text-foreground-muted'>{children}</span>

const Empty = ({ children }: { children: string }) => <p className='text-sm text-foreground-muted'>{children}</p>

const HardwareList = ({
  title,
  empty,
  items
}: {
  title: string
  empty: string
  items: { key: string; node: ReactNode }[]
}) => (
  <div className='grid gap-2'>
    <h3 className='text-sm font-medium'>{title}</h3>
    {items.length === 0 ? (
      <Empty>{empty}</Empty>
    ) : (
      <ul className='grid gap-1.5 text-sm'>
        {items.map(item => (
          <li
            key={item.key}
            className='flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 [overflow-wrap:anywhere]'
          >
            {item.node}
          </li>
        ))}
      </ul>
    )}
  </div>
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

const DiskSource = ({ disk }: { disk: Disk }) => {
  const t = useTranslations('virtualMachines.admin.machine.hardware')
  return (
    <span className='min-w-0 font-mono text-xs text-foreground-muted'>{diskSourceText(disk) ?? t('sourceNone')}</span>
  )
}

const Attachment = ({ attachment }: { attachment: NetworkInterface['attachment'] }) => {
  const t = useTranslations('virtualMachines.admin.machine.hardware')
  if (attachment.kind === 'network') return <Muted>{t('attachment.network', { name: attachment.network ?? '' })}</Muted>
  if (attachment.kind === 'bridge') return <Muted>{t('attachment.bridge', { name: attachment.bridge ?? '' })}</Muted>
  if (attachment.kind === 'direct') return <Muted>{t('attachment.direct', { name: attachment.device ?? '' })}</Muted>
  return <Muted>{t('attachment.other')}</Muted>
}

const Listen = ({ listen }: { listen: Graphics['listen'] }) => {
  const t = useTranslations('virtualMachines.admin.machine.hardware')
  const port = listen.port ? `, ${t('port', { port: String(listen.port) })}` : ''
  if (listen.kind === 'address') return <Muted>{`${listen.address ?? ''}${port}`}</Muted>
  if (listen.kind === 'socket') return <Muted>{t('listen.socket', { path: listen.path ?? '' })}</Muted>
  if (listen.kind === 'network') return <Muted>{t('listen.network', { name: listen.network ?? '' })}</Muted>
  return <Muted>{t('listen.none')}</Muted>
}

/** Disks, network interfaces and graphics. Without the permission to view backend details the hardware is absent. */
export const HardwareSection = ({ machine }: { machine: Machine }) => {
  const t = useTranslations('virtualMachines.admin.machine')
  const tHardware = useTranslations('virtualMachines.admin.machine.hardware')
  const { disks, interfaces, graphics } = machine
  return (
    <Section
      surface='panel'
      title={t('sections.hardware')}
    >
      {disks && interfaces && graphics ? (
        <div className='grid gap-5 lg:grid-cols-3'>
          <HardwareList
            title={tHardware('disks')}
            empty={tHardware('noDisks')}
            items={disks.map(disk => ({
              key: disk.target,
              node: (
                <Fragment>
                  <span className='font-mono text-xs'>{disk.target}</span>
                  <span>{tHardware(`device.${disk.device}`)}</span>
                  {disk.bus ? <Muted>{tHardware('bus', { bus: disk.bus })}</Muted> : null}
                  <DiskSource disk={disk} />
                </Fragment>
              )
            }))}
          />
          <HardwareList
            title={tHardware('interfaces')}
            empty={tHardware('noInterfaces')}
            items={interfaces.map(device => ({
              key: device.mac,
              node: (
                <Fragment>
                  <span className='font-mono text-xs'>{device.mac}</span>
                  {device.model ? <span>{device.model}</span> : null}
                  <Attachment attachment={device.attachment} />
                </Fragment>
              )
            }))}
          />
          <HardwareList
            title={tHardware('graphics')}
            empty={tHardware('noGraphics')}
            items={graphics.map((device, index) => ({
              key: `${device.type}-${index}`,
              node: (
                <Fragment>
                  <span className='uppercase'>{device.type}</span>
                  <Listen listen={device.listen} />
                </Fragment>
              )
            }))}
          />
        </div>
      ) : (
        <Notice
          tone='info'
          title={tHardware('hidden')}
        />
      )}
    </Section>
  )
}

/** How ready the machine's console is: VNC, pointer, clipboard, keyboard layout and automation. */
export const ConsoleReadinessSection = ({
  info,
  actions
}: {
  info: VirtualMachineConsoleInfo
  actions?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.admin.machine')
  const tConsole = useTranslations('virtualMachines.admin.machine.console')
  const vncReason = info.vnc.reason ? tConsole(`vncReason.${info.vnc.reason}`) : null
  const clipboardReason = info.clipboard.reason ? tConsole(`clipboardReason.${info.clipboard.reason}`) : null
  const fields: DetailField[] = [
    {
      label: tConsole('vnc'),
      value: (
        <>
          {tConsole(`vncState.${info.vnc.state}`)}
          {vncReason ? <Muted>{` · ${vncReason}`}</Muted> : null}
        </>
      )
    },
    { label: tConsole('pointer'), value: tConsole(`pointerState.${info.pointer}`) },
    {
      label: tConsole('clipboard'),
      value: (
        <>
          {tConsole(`clipboardState.${info.clipboard.state}`)}
          {clipboardReason ? <Muted>{` · ${clipboardReason}`}</Muted> : null}
        </>
      )
    },
    { label: tConsole('keyboardLayout'), value: info.keyboardLayout.toUpperCase() },
    { label: tConsole('automation'), value: tConsole(`automationState.${info.automation.automation}`) },
    { label: tConsole('viewerInput'), value: tConsole(`viewerInputState.${info.automation.viewerInput}`) }
  ]
  return (
    <Section
      surface='panel'
      title={t('sections.console')}
      actions={actions}
    >
      <DetailFields fields={fields} />
    </Section>
  )
}
