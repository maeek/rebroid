'use client'

import { useState } from 'react'
import { IconRobot } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/ui/hint'
import { Meter, usageTone } from '@/components/ui/meter'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { useFailureText } from '@/hooks/use-failure-text'
import { useRefreshAction } from '@/hooks/use-refresh-action'
import { useFormatters } from '@/lib/use-formatters'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { useMachineGuestInfo } from '../use-machine-insights'
import { usedShare } from './health-findings'
import type { VirtualMachineGuestInfo } from '@/shared/contracts/virtual-machines'

const Filesystems = ({ filesystems }: { filesystems: VirtualMachineGuestInfo['filesystems'] }) => {
  const t = useTranslations('virtualMachines.machine.health.guest')
  const { bytes } = useFormatters()
  const size = (value: number) => bytes(value, { precision: 'compact' })
  return (
    <ul className='grid gap-3'>
      {filesystems.map(filesystem => {
        const share = usedShare(filesystem.usedBytes, filesystem.totalBytes)
        const usage =
          filesystem.usedBytes !== null && filesystem.totalBytes !== null
            ? t('used', { used: size(filesystem.usedBytes), total: size(filesystem.totalBytes) })
            : null
        return (
          <li
            key={`${filesystem.mountpoint}:${filesystem.name}`}
            className='grid gap-1.5'
          >
            <div className='flex flex-wrap items-baseline gap-x-3 gap-y-0.5'>
              <span className='font-mono text-sm font-medium'>{filesystem.mountpoint}</span>
              <span className='text-xs text-foreground-muted'>
                {[filesystem.type, ...filesystem.disks].filter(Boolean).join(' · ')}
              </span>
              {usage ? <span className='ms-auto text-sm tabular-nums text-foreground-muted'>{usage}</span> : null}
            </div>
            {share !== null && usage ? (
              <Meter
                value={share}
                tone={usageTone(share)}
                label={t('meter', { mountpoint: filesystem.mountpoint })}
                valueText={usage}
              />
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

const Addresses = ({ reports }: { reports: VirtualMachineGuestInfo['addresses'] }) => {
  const t = useTranslations('virtualMachines.machine.health.guest')
  return (
    <ul className='grid gap-3'>
      {reports.map(report => (
        <li
          key={report.source}
          className='grid gap-2'
        >
          <div className='flex items-center gap-2'>
            <Badge variant={report.status === 'ok' ? 'info' : 'neutral'}>{t(`source.${report.source}`)}</Badge>
            {report.status === 'unavailable' ? (
              <span className='text-xs text-foreground-muted'>{t('sourceUnavailable')}</span>
            ) : null}
            {report.status === 'ok' && report.interfaces.length === 0 ? (
              <span className='text-xs text-foreground-muted'>{t('noAddresses')}</span>
            ) : null}
          </div>
          {report.interfaces.map(item => (
            <div
              key={`${item.name}:${item.mac ?? ''}`}
              className='grid gap-0.5 ps-1'
            >
              <span className='text-sm'>
                {item.name}
                {item.mac ? <span className='ms-2 font-mono text-xs text-foreground-muted'>{item.mac}</span> : null}
              </span>
              <span className='flex flex-wrap gap-x-3 font-mono text-xs'>
                {item.addresses.map(address => (
                  <span key={`${address.address}/${address.prefix}`}>
                    {address.address}/{address.prefix}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </li>
      ))}
    </ul>
  )
}

const GuestDetails = ({ info }: { info: VirtualMachineGuestInfo }) => {
  const t = useTranslations('virtualMachines.machine.health.guest')
  const os = info.os
  const fields: DetailField[] = [
    { label: t('hostname'), value: info.hostname, copyValue: info.hostname ?? undefined },
    { label: t('os'), value: os ? [os.name, os.version].filter(Boolean).join(' ') || null : null },
    { label: t('kernel'), value: os?.kernel ?? null, code: true },
    { label: t('arch'), value: os?.machine ?? null },
    { label: t('timezone'), value: info.timezone },
    {
      label: t('readAt'),
      value: (
        <DateTimeValue
          value={new Date(info.readAtMs).toISOString()}
          showSeconds
        />
      )
    }
  ]
  return (
    <div className='grid gap-6'>
      {info.agent === 'connected' ? (
        <DetailFields fields={fields} />
      ) : (
        <Hint
          live
          title={t('unavailable.title')}
          className='text-sm'
        >
          {t('unavailable.description')}
        </Hint>
      )}
      {info.filesystems.length > 0 ? (
        <div className='grid gap-3'>
          <h3 className='text-sm font-medium'>{t('filesystems')}</h3>
          <Filesystems filesystems={info.filesystems} />
        </div>
      ) : null}
      <div className='grid gap-3'>
        <h3 className='text-sm font-medium'>{t('addresses')}</h3>
        <Addresses reports={info.addresses} />
      </div>
    </div>
  )
}

/**
 * What the QEMU guest agent reports from inside the guest. Asked only on request: the agent answers slowly or not at
 * all, and the host waits for it.
 */
export const GuestAgentSection = ({ hostId, uuid, running }: { hostId: string; uuid: string; running: boolean }) => {
  const t = useTranslations('virtualMachines.machine.health.guest')
  const failureText = useFailureText()
  const [asked, setAsked] = useState(false)
  const query = useMachineGuestInfo(hostId, uuid, asked && running)
  const { refreshing, refresh, refreshResult } = useRefreshAction(async () => (await query.refetch()).isSuccess)
  const info = query.data

  let body
  if (!running) {
    body = <p className='text-sm text-foreground-muted'>{t('stopped')}</p>
  } else if (query.isError) {
    body = (
      <Notice
        tone='danger'
        title={t('loadFailed')}
        description={failureText.message(query.error)}
        retry={{ onRetry: () => void query.refetch(), pending: query.isFetching }}
      />
    )
  } else if (info) {
    body = <GuestDetails info={info} />
  } else {
    body = <p className='text-sm text-foreground-muted'>{t('hint')}</p>
  }

  let action = null
  if (running && !asked) {
    action = (
      <Button
        size='sm'
        variant='secondary'
        onClick={() => setAsked(true)}
      >
        <IconRobot className='size-4' />
        {t('ask')}
      </Button>
    )
  } else if (running) {
    action = (
      <PlatformPageRefreshButton
        showLabel
        label={t('refresh')}
        isRefreshing={refreshing || query.isFetching}
        pendingLabel={t('asking')}
        refreshResult={refreshResult}
        onRefresh={() => void refresh()}
      />
    )
  }

  return (
    <Section
      surface='panel'
      title={t('title')}
      description={t('description')}
      actions={action}
    >
      {info?.agent === 'connected' ? (
        <Badge
          variant='success'
          className='w-fit'
        >
          {t('connected')}
        </Badge>
      ) : null}
      {body}
    </Section>
  )
}
