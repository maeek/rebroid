'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { ipv4Subnet, ipv4Text, ipv4Value, type NetworkIp } from './network-settings-model'

const percent = (value: number, start: number, span: number) => `${((value - start) / span) * 100}%`

/** The hatch that marks addresses nothing hands out. */
const freeHatch =
  'bg-[repeating-linear-gradient(135deg,color-mix(in_oklab,var(--color-surface-border)_70%,transparent)_0_1px,transparent_1px_7px)]'

type Span = { from: number; to: number }

/** Merges overlapping or touching spans, so counts never count an address twice. */
const merge = (spans: Span[]) =>
  [...spans]
    .sort((left, right) => left.from - right.from)
    .reduce<Span[]>((merged, span) => {
      const last = merged.at(-1)
      if (last && span.from <= last.to + 1) last.to = Math.max(last.to, span.to)
      else merged.push({ ...span })
      return merged
    }, [])

const inside = (spans: Span[], value: number) => spans.some(span => value >= span.from && value <= span.to)

/**
 * An IPv4 subnet drawn as one bar: the DHCP ranges as filled spans over hatched unassigned space, with the network's
 * own address and each fixed lease as pins above it. Ranges outside the subnet are clipped, so the bar never claims
 * more than the subnet holds. The counts above the bar double as its legend.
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
      ? [{ from: clippedFrom, to: clippedTo, label: `${ipv4Text(clippedFrom)} – ${ipv4Text(clippedTo)}` }]
      : []
  })
  const hosts = (ip.dhcp?.hosts ?? []).flatMap(host => {
    const value = ipv4Value(host.ip)
    return value !== null && value >= subnet.first && value <= subnet.last ? [{ value, host }] : []
  })
  const pool = merge(ranges)
  const poolSize = pool.reduce((total, range) => total + range.to - range.from + 1, 0)
  const outsidePool = new Set(
    [subnet.address, ...hosts.map(({ value }) => value)].filter(value => !inside(pool, value))
  )
  const usable = subnet.size - 2
  const free = Math.max(0, usable - poolSize - outsidePool.size)
  const poolLabel = (from: number, to: number) => t('pool', { range: `${ipv4Text(from)} – ${ipv4Text(to)}` })

  return (
    <figure
      aria-label={t('label', { hosts: usable, pool: poolSize, fixed: hosts.length })}
      className='grid gap-3'
    >
      <dl className='grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-x-4 gap-y-2'>
        <Stat
          swatch='bg-success'
          label={t('legendGateway')}
          value={<span className='font-mono text-sm'>{ip.address}</span>}
        />
        <Stat
          swatch='bg-primary/50 ring-1 ring-primary/60 ring-inset'
          label={t('legendPool')}
          value={poolSize.toLocaleString()}
        />
        <Stat
          swatch='bg-warning'
          label={t('legendFixed')}
          value={hosts.length.toLocaleString()}
        />
        <Stat
          swatch={cn('ring-1 ring-surface-border ring-inset', freeHatch)}
          label={t('legendFree')}
          value={free.toLocaleString()}
        />
      </dl>
      <div aria-hidden='true'>
        <div className='relative h-4'>
          {hosts.map(({ value, host }) => (
            <Pin
              key={`${value}-${host.mac ?? host.name}`}
              left={percent(value + 0.5, start, span)}
              className='bg-warning'
              label={t('fixed', { ip: host.ip, name: host.name ?? host.mac ?? '' })}
            />
          ))}
          <Pin
            left={percent(subnet.address + 0.5, start, span)}
            className='z-[1] bg-success'
            label={t('gateway', { ip: ip.address })}
          />
        </div>
        <div
          className={cn(
            'relative h-8 overflow-hidden rounded-control ring-1 ring-surface-border/70 ring-inset',
            freeHatch
          )}
        >
          {pool.map(range => {
            const width = (range.to + 1 - range.from) / span
            return (
              <Tooltip key={`${range.from}-${range.to}`}>
                <TooltipTrigger asChild>
                  <span
                    className='absolute inset-y-0 flex items-center justify-center overflow-hidden border-x border-primary/60 bg-[color-mix(in_oklab,var(--color-primary)_22%,var(--color-surface))] px-2 text-xs text-primary'
                    style={{ left: percent(range.from, start, span), width: `max(0.25rem, ${width * 100}%)` }}
                  >
                    {width > 0.3 ? (
                      <span className='truncate font-mono'>{`${ipv4Text(range.from)} – ${ipv4Text(range.to)}`}</span>
                    ) : null}
                  </span>
                </TooltipTrigger>
                <TooltipContent>{poolLabel(range.from, range.to)}</TooltipContent>
              </Tooltip>
            )
          })}
          {hosts.map(({ value, host }) => (
            <span
              key={`${value}-${host.mac ?? host.name}`}
              className='pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-warning/80'
              style={{ left: percent(value + 0.5, start, span) }}
            />
          ))}
          <span
            className='pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-success'
            style={{ left: percent(subnet.address + 0.5, start, span) }}
          />
        </div>
        <div className='mt-1.5 flex justify-between gap-4 font-mono text-xs text-foreground-muted'>
          <span>{ipv4Text(subnet.network)}</span>
          <span>{ipv4Text(subnet.broadcast)}</span>
        </div>
      </div>
    </figure>
  )
}

const Stat = ({ swatch, label, value }: { swatch: string; label: string; value: ReactNode }) => (
  <div className='grid min-w-0 gap-0.5'>
    <dt className='flex items-center gap-1.5 text-xs text-foreground-muted'>
      <span
        aria-hidden='true'
        className={cn('size-2.5 shrink-0 rounded-[0.2rem]', swatch)}
      />
      <span className='truncate'>{label}</span>
    </dt>
    <dd className='text-base font-medium tabular-nums'>{value}</dd>
  </div>
)

/** A marker above the bar for one address, its stem running down to the bar. */
const Pin = ({ left, className, label }: { left: string; className: string; label: string }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <span
        className='absolute bottom-0 flex h-4 w-3 -translate-x-1/2 cursor-default flex-col items-center'
        style={{ left }}
      >
        <span className={cn('size-2.5 shrink-0 rounded-full ring-2 ring-surface', className)} />
        <span className={cn('w-px flex-1', className)} />
      </span>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
)
