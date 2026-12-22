import { withQuery } from '@/shared/navigation/path'
import { poolHref, poolViewHref } from './inventory-model'
import { networkHref } from './network-model'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { Route } from 'next'

type Machine = VirtualMachineDetailRead['machine']

/** Where a machine's disks and networks live in the administration pages, keyed by disk target and network name. */
export type MachineHardwareLinks = {
  /** The pool page for a disk image, with the volume the page should show first. */
  disks: Record<string, { href: Route; pool: string; volume: string | null }>
  /** The network page for a network name. */
  networks: Record<string, Route>
}

export const noHardwareLinks: MachineHardwareLinks = { disks: {}, networks: {} }

type PoolRef = { hostId: string; uuid: string; name: string; path: string | null }

const trimTrailingSlash = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path)

/** The pool whose directory holds the path, and the file's name below it. */
const poolOfPath = (pools: readonly PoolRef[], path: string) => {
  let best: { pool: PoolRef; name: string } | null = null
  for (const pool of pools) {
    if (!pool.path) continue
    const root = trimTrailingSlash(pool.path)
    const prefix = root === '/' ? '/' : `${root}/`
    if (!path.startsWith(prefix) || path.length === prefix.length) continue
    if (!best || root.length > (best.pool.path ?? '').length) best = { pool, name: path.slice(prefix.length) }
  }
  return best
}

const diskLink = (
  source: NonNullable<NonNullable<Machine['disks']>[number]['source']>,
  pools: readonly PoolRef[],
  volumesOf: (poolUuid: string) => readonly string[] | undefined
) => {
  if (source.pool && source.volume) {
    const pool = pools.find(candidate => candidate.name === source.pool)
    return pool ? { pool, volume: source.volume } : null
  }
  if (!source.path) return null
  const found = poolOfPath(pools, source.path)
  if (!found) return null
  const volumes = volumesOf(found.pool.uuid)
  return { pool: found.pool, volume: volumes?.includes(found.name) ? found.name : null }
}

/** Matches disks to pool volumes and interface networks to networks of the machine's host. */
export const machineHardwareLinks = (
  machine: Pick<Machine, 'hostId' | 'disks' | 'interfaces'>,
  inventory: {
    pools: readonly PoolRef[]
    networks: readonly { hostId: string; uuid: string; name: string }[]
    volumesOf: (poolUuid: string) => readonly string[] | undefined
  }
): MachineHardwareLinks => {
  const disks: MachineHardwareLinks['disks'] = {}
  for (const disk of machine.disks ?? []) {
    if (!disk.source) continue
    const link = diskLink(disk.source, inventory.pools, inventory.volumesOf)
    if (!link) continue
    disks[disk.target] = {
      href: link.volume ? withQuery(poolViewHref(link.pool, 'volumes'), { volume: link.volume }) : poolHref(link.pool),
      pool: link.pool.name,
      volume: link.volume
    }
  }
  const networks: MachineHardwareLinks['networks'] = {}
  for (const nic of machine.interfaces ?? []) {
    const name = nic.attachment.kind === 'network' ? nic.attachment.network : undefined
    if (!name) continue
    const network = inventory.networks.find(candidate => candidate.name === name)
    if (network) networks[name] = networkHref(network)
  }
  return { disks, networks }
}
