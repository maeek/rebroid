'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { Notice, type NoticeTone } from '@/components/ui/notice'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'

type NoticeKind = 'unknown' | 'stale'

const noticeTone = (host: HostReadStatus): NoticeTone => {
  if (host.state === 'host-key-changed') return 'danger'
  return host.state === 'connecting' || host.state === 'not-enrolled' ? 'info' : 'warning'
}

/** What a host's read state says about its machines, or null when there is nothing to say. */
export const hostNoticeKind = (host: HostReadStatus): NoticeKind | null => {
  if (host.state === 'disabled') return null
  if (!host.available) return 'unknown'
  return host.stale ? 'stale' : null
}

/** One notice per host whose machines are not known yet or are the last known ones. */
export const HostReadStatusNotices = ({ hosts }: { hosts: readonly HostReadStatus[] }) => {
  const t = useTranslations('virtualMachines.hostNotice')
  const format = useFormatter()
  const notices = hosts.flatMap(host => {
    const kind = hostNoticeKind(host)
    return kind ? [{ host, kind }] : []
  })
  if (notices.length === 0) return null

  return (
    <div className='flex flex-col gap-2'>
      {notices.map(({ host, kind }) => {
        const since = host.refreshedAt ? new Date(host.refreshedAt) : null
        const known = kind === 'stale' && since !== null && !Number.isNaN(since.getTime())
        const state = host.state === 'connected' ? 'connecting' : host.state
        const time = known
          ? format.dateTime(since, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
          : undefined
        return (
          <Notice
            key={host.hostId}
            tone={noticeTone(host)}
            title={
              known
                ? t(`stale.${state}`, { name: host.name, time: time ?? '' })
                : t(`unknown.${state}`, { name: host.name })
            }
          />
        )
      })}
    </div>
  )
}
