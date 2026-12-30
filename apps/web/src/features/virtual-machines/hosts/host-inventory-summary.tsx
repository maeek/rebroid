'use client'

import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatBytes } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import { DetailTableSection } from '../admin/detail-table-section'
import { poolHref } from '../admin/inventory-model'
import { networkHref } from '../admin/network-model'
import {
  attentionItems,
  attentionLimit,
  machineStateGroups,
  machineSummary,
  networkSummary,
  poolSummary,
  type AttentionItem
} from './host-inventory-model'
import type {
  VirtualMachineNetworkList,
  VirtualMachineStoragePoolList,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'
import type { Route } from 'next'

export type HostInventory = {
  /** Each is undefined while it is read, and null when it could not be. */
  machines?: readonly VirtualMachineSummary[] | null
  networks?: VirtualMachineNetworkList | null
  pools?: VirtualMachineStoragePoolList | null
}

type Segment = { key: string; label: string; count: number; className: string }

const segmentClassNames: Record<string, string> = {
  running: 'bg-primary',
  active: 'bg-primary',
  paused: 'bg-info',
  degraded: 'bg-warning',
  crashed: 'bg-danger',
  off: 'bg-foreground-muted/45',
  inactive: 'bg-foreground-muted/45',
  other: 'bg-foreground-muted/25'
}

const StateBar = ({ segments, total, label }: { segments: Segment[]; total: number; label: string }) => (
  <div className='grid gap-2'>
    <div
      role='img'
      aria-label={label}
      className='flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-band'
    >
      {total > 0
        ? segments.map(segment =>
            segment.count > 0 ? (
              <span
                key={segment.key}
                className={cn('block h-full', segment.className)}
                style={{ width: `${(segment.count / total) * 100}%` }}
              />
            ) : null
          )
        : null}
    </div>
    <ul className='flex flex-wrap gap-x-3.5 gap-y-1 text-sm'>
      {segments
        .filter(segment => segment.count > 0)
        .map(segment => (
          <li
            key={segment.key}
            className='inline-flex items-center gap-1.5'
          >
            <span className={cn('size-1.5 rounded-full', segment.className)} />
            {segment.label}
          </li>
        ))}
    </ul>
  </div>
)

/** The count, its bar and the facts, each at the height of the real one. */
const SummarySkeleton = ({ facts }: { facts: number }) => (
  <>
    <Skeleton className='h-7.5 w-12' />
    <div className='grid gap-2'>
      <Skeleton className='h-2 w-full rounded-full' />
      <Skeleton className='h-5 w-32' />
    </div>
    <div className='grid gap-1.5 border-t border-surface-border/60 pt-3'>
      {Array.from({ length: facts }, (_, index) => (
        <Skeleton
          key={index}
          className='h-5 w-full'
        />
      ))}
    </div>
  </>
)

const SummaryCard = ({
  title,
  href,
  total,
  segments,
  facts,
  unavailable
}: {
  title: string
  href: Route
  /** Undefined while it is read, null when it could not be. */
  total: number | null | undefined
  segments: Segment[]
  facts: { label: string; value: string }[]
  unavailable: string
}) => {
  const t = useTranslations('virtualMachines.hosts.inventory')
  return (
    <div className={cn(panelSurfaceClassName, 'grid content-start gap-3.5 p-6 max-sm:p-4')}>
      <div className='flex items-center gap-2'>
        <h3 className='flex-1 text-base font-medium'>{title}</h3>
        <Button
          asChild
          variant='secondary'
          size='sm'
        >
          <Link href={href}>{t('openList')}</Link>
        </Button>
      </div>
      {total === undefined ? <SummarySkeleton facts={2} /> : null}
      {total === null ? <p className='text-sm text-foreground-muted'>{unavailable}</p> : null}
      {typeof total === 'number' ? (
        <>
          <span className='text-3xl leading-none font-medium tabular-nums'>{total}</span>
          <StateBar
            segments={segments}
            total={total}
            label={segments.map(segment => `${segment.label}`).join(', ')}
          />
          <dl className='grid gap-1.5 border-t border-surface-border/60 pt-3 text-sm'>
            {facts.map(fact => (
              <div
                key={fact.label}
                className='flex gap-3'
              >
                <dt className='flex-1 text-foreground-muted'>{fact.label}</dt>
                <dd className='tabular-nums'>{fact.value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : null}
    </div>
  )
}

const itemHref = (item: AttentionItem) => {
  if (item.kind === 'machine') return virtualMachineHref(item.machine.hostId, item.machine.uuid)
  if (item.kind === 'network') return networkHref(item.network)
  return poolHref(item.pool)
}

const itemName = (item: AttentionItem) => {
  if (item.kind === 'machine') return item.machine.displayName ?? item.machine.name
  if (item.kind === 'network') return item.network.name
  return item.pool.name
}

const AttentionTable = ({ items }: { items: AttentionItem[] }) => {
  const t = useTranslations('virtualMachines.hosts.inventory')
  const shown = items.slice(0, attentionLimit)
  return (
    <DetailTableSection
      title={t('attention.title')}
      count={items.length}
      footer={items.length > attentionLimit ? t('attention.more', { count: items.length - attentionLimit }) : undefined}
    >
      <Table>
        <TableHeader>
          <TableRow className='hover:bg-transparent'>
            <TableHead className='px-4'>{t('attention.resource')}</TableHead>
            <TableHead className='px-4'>{t('attention.kind')}</TableHead>
            <TableHead className='px-4'>{t('attention.problem')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map(item => (
            <TableRow key={`${item.kind}/${itemHref(item)}`}>
              <TableCell className='px-4 py-3'>
                <ResourceLink href={itemHref(item)}>{itemName(item)}</ResourceLink>
              </TableCell>
              <TableCell className='px-4 py-3'>{t(`attention.kinds.${item.kind}`)}</TableCell>
              <TableCell
                className={cn(
                  'px-4 py-3',
                  item.problem === 'crashed' || item.problem === 'inaccessible' ? 'text-danger' : 'text-warning'
                )}
              >
                {item.message ?? t(`attention.problems.${item.problem}`)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </DetailTableSection>
  )
}

/** A host's machines, networks and pools as counts that stay one size however many there are, and what needs attention. */
export const HostInventorySummary = ({ hostId, inventory }: { hostId: string; inventory: HostInventory }) => {
  const t = useTranslations('virtualMachines.hosts.inventory')
  const locale = useLocale()
  const size = (bytes: number) => formatBytes(bytes, { precision: 'compact', locale })
  const query = { host: hostId }
  const machines = inventory.machines && machineSummary(inventory.machines)
  const networks = inventory.networks && networkSummary(inventory.networks.networks)
  const pools = inventory.pools && poolSummary(inventory.pools.pools)
  const attention = attentionItems({
    machines: inventory.machines ?? [],
    networks: inventory.networks?.networks ?? [],
    pools: inventory.pools?.pools ?? []
  })
  return (
    <>
      <section className='grid gap-3'>
        <h2 className='text-base font-medium'>{t('title')}</h2>
        <div className='grid gap-4 md:grid-cols-3'>
          <SummaryCard
            title={t('machines.title')}
            href={withQuery(pagePath('/admin/virtual-machines/machines'), query)}
            total={machines && machines.total}
            unavailable={t('unavailable')}
            segments={machineStateGroups.map(group => ({
              key: group,
              label: t(`machines.state.${group}`, { count: String(machines?.counts[group] ?? 0) }),
              count: machines?.counts[group] ?? 0,
              className: segmentClassNames[group]
            }))}
            facts={
              machines
                ? [
                    { label: t('machines.runningVcpus'), value: String(machines.runningVcpus) },
                    { label: t('machines.runningMemory'), value: size(machines.runningMemoryBytes) }
                  ]
                : []
            }
          />
          <SummaryCard
            title={t('networks.title')}
            href={withQuery(pagePath('/admin/virtual-machines/networks'), query)}
            total={networks && networks.total}
            unavailable={t('unavailable')}
            segments={
              networks
                ? [
                    {
                      key: 'active',
                      label: t('networks.active', { count: String(networks.active) }),
                      count: networks.active,
                      className: segmentClassNames.active
                    },
                    {
                      key: 'inactive',
                      label: t('networks.inactive', { count: String(networks.total - networks.active) }),
                      count: networks.total - networks.active,
                      className: segmentClassNames.inactive
                    }
                  ]
                : []
            }
            facts={
              networks
                ? [
                    {
                      label: t('networks.autostart'),
                      value: t('ofTotal', { count: String(networks.autostart), total: String(networks.total) })
                    },
                    {
                      label: t('networks.forward'),
                      value: networks.forwards.map(([mode, count]) => `${count} ${mode}`).join(' · ') || '—'
                    }
                  ]
                : []
            }
          />
          <SummaryCard
            title={t('pools.title')}
            href={withQuery(pagePath('/admin/virtual-machines/storage-pools'), query)}
            total={pools && pools.total}
            unavailable={t('unavailable')}
            segments={
              pools
                ? (['running', 'degraded', 'inactive'] as const).map(group => ({
                    key: group,
                    label: t(`pools.state.${group}`, { count: String(pools.counts[group]) }),
                    count: pools.counts[group],
                    className: segmentClassNames[group]
                  }))
                : []
            }
            facts={
              pools
                ? [
                    {
                      label: t('pools.allocated'),
                      value: t('sizeOf', { used: size(pools.allocationBytes), total: size(pools.capacityBytes) })
                    },
                    { label: t('pools.free'), value: size(Math.max(0, pools.capacityBytes - pools.allocationBytes)) }
                  ]
                : []
            }
          />
        </div>
      </section>
      {attention.length > 0 ? <AttentionTable items={attention} /> : null}
    </>
  )
}
