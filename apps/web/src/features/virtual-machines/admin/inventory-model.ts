import { pagePath } from '@/shared/navigation/path'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'
import type { MachineStateTone } from '@/shared/model/machines/machine-state-tone'
import type { SortingState } from '@tanstack/react-table'

/** What one host answered for an inventory list, or `list: null` when the read itself failed. */
export type HostRead<List extends { host: HostReadStatus }> = { hostId: string; name: string; list: List | null }

export const allHosts = 'all'

/** The read state of every host that answered, in host order. */
export const answeredHosts = <List extends { host: HostReadStatus }>(reads: readonly HostRead<List>[]) =>
  reads.flatMap(read => (read.list ? [read.list.host] : []))

export const failedHostNames = <List extends { host: HostReadStatus }>(reads: readonly HostRead<List>[]) =>
  reads.filter(read => read.list === null).map(read => read.name)

export const hostNameOf = (reads: readonly { hostId: string; name: string }[], hostId: string) =>
  reads.find(read => read.hostId === hostId)?.name ?? hostId

/** The host filter's value from a `?host=` link: only a host that exists is kept. */
export const initialHostFilter = (reads: readonly { hostId: string }[], requested: string | undefined) =>
  requested && reads.some(read => read.hostId === requested) ? requested : allHosts

export const sortInventory = <Row>(
  rows: readonly Row[],
  sorting: SortingState,
  text: (row: Row, id: string) => string,
  numbers: ReadonlySet<string> = new Set(),
  number: (row: Row, id: string) => number = () => 0
) => {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  return rows.toSorted((left, right) => {
    for (const { id, desc } of sorting) {
      const result = numbers.has(id)
        ? number(left, id) - number(right, id)
        : collator.compare(text(left, id), text(right, id))
      if (result) return desc ? -result : result
    }
    return 0
  })
}

const poolTones = {
  running: 'success',
  building: 'info',
  degraded: 'warning',
  inaccessible: 'danger',
  inactive: 'neutral'
} as const satisfies Record<string, MachineStateTone>

export const poolStateTone = (state: keyof typeof poolTones): MachineStateTone => poolTones[state]

/** How much of a pool's capacity is allocated, from 0 to 1. Null when the capacity is unknown or zero. */
export const poolAllocationShare = (pool: { capacityBytes: number; allocationBytes: number }) =>
  pool.capacityBytes > 0 ? Math.min(1, Math.max(0, pool.allocationBytes / pool.capacityBytes)) : null

/** Allocation at or above this share draws the bar in the warning tone. */
export const poolWarningShare = 0.9

export const poolPage = '/admin/virtual-machines/storage-pools/[hostId]/[poolUuid]'

export const poolHref = (pool: { hostId: string; uuid: string }) =>
  pagePath(poolPage, { hostId: pool.hostId, poolUuid: pool.uuid })

/** The sections of a storage pool's page. */
export const poolViews = ['overview', 'volumes'] as const
export type PoolView = (typeof poolViews)[number]

export const poolViewHref = (pool: { hostId: string; uuid: string }, view: PoolView) =>
  view === 'overview' ? poolHref(pool) : pagePath(`${poolPage}/${view}`, { hostId: pool.hostId, poolUuid: pool.uuid })
