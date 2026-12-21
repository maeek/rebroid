'use client'

import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { dhcpPoolSize, ipv4Subnet, ipv4Text, ipv4Value, type NetworkIp } from './network-settings-model'

const percent = (value: number, start: number, span: number) => `${((value - start) / span) * 100}%`

/**
 * An IPv4 subnet drawn as one bar: the DHCP ranges as filled spans, the network's own address and each fixed lease
 * as marks. Ranges outside the subnet are clipped, so the bar never claims more than the subnet holds.
 */
export const NetworkSubnetMap = ({ ip }: { ip: NetworkIp }) => {
  const t = useTranslations('virtualMachines.admin.networks.config.subnet')
  const subnet = ipv4Subnet(ip)
  if (!subnet) return null
  const start = subnet.network
  const span = subnet.size
  const ranges = (ip.dhcp?.ranges ?? []).flatMap(range => {
    const from = ipv4Value(range.start)
    const to = ipv4Value(range.end)
    if (from === null || to === null || to < from) return []
    const clippedFrom = Math.max(from, subnet.first)
    const clippedTo = Math.min(to, subnet.last)
    return clippedTo >= clippedFrom
      ? [{ from: clippedFrom, to: clippedTo, label: `${range.start} – ${range.end}` }]
      : []
  })
  const hosts = (ip.dhcp?.hosts ?? []).flatMap(host => {
    const value = ipv4Value(host.ip)
    return value !== null && value >= subnet.first && value <= subnet.last ? [{ value, host }] : []
  })
  const pool = dhcpPoolSize(ip) ?? 0
  return (
    <div className='grid gap-2'>
      <div
        role='img'
        aria-label={t('label', { hosts: subnet.size - 2, pool, fixed: hosts.length })}
        className='relative h-7 overflow-hidden rounded-control bg-surface-band ring-1 ring-surface-border/50'
      >
        {ranges.map(range => (
          <Tooltip key={`${range.from}-${range.to}`}>
            <TooltipTrigger asChild>
              <span
                className='absolute inset-y-1 rounded-[0.3rem] bg-primary/25 ring-1 ring-primary/40 ring-inset'
                style={{
                  left: percent(range.from, start, span),
                  width: `max(0.25rem, ${percent(range.to + 1, range.from, span)})`
                }}
              />
            </TooltipTrigger>
            <TooltipContent>{t('pool', { range: range.label })}</TooltipContent>
          </Tooltip>
        ))}
        {hosts.map(({ value, host }) => (
          <Tooltip key={`${value}-${host.mac ?? host.name}`}>
            <TooltipTrigger asChild>
              <span
                className='absolute inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-warning'
                style={{ left: percent(value + 0.5, start, span) }}
              />
            </TooltipTrigger>
            <TooltipContent>{t('fixed', { ip: host.ip, name: host.name ?? host.mac ?? '' })}</TooltipContent>
          </Tooltip>
        ))}
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              className='absolute inset-y-0 w-1 -translate-x-1/2 rounded-full bg-success'
              style={{ left: percent(subnet.address + 0.5, start, span) }}
            />
          </TooltipTrigger>
          <TooltipContent>{t('gateway', { ip: ip.address })}</TooltipContent>
        </Tooltip>
      </div>
      <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-foreground-muted'>
        <span className='font-mono'>{ipv4Text(subnet.network)}</span>
        <span className='flex flex-wrap items-center gap-x-4 gap-y-1'>
          <Legend className='bg-success'>{t('legendGateway')}</Legend>
          <Legend className='bg-primary/40'>{t('legendPool', { count: pool })}</Legend>
          <Legend className='bg-warning'>{t('legendFixed', { count: hosts.length })}</Legend>
        </span>
        <span className='font-mono'>{ipv4Text(subnet.broadcast)}</span>
      </div>
    </div>
  )
}

const Legend = ({ className, children }: { className: string; children: string }) => (
  <span className='inline-flex items-center gap-1.5'>
    <span
      aria-hidden='true'
      className={cn('size-2 rounded-full', className)}
    />
    {children}
  </span>
)
