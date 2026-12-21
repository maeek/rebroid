'use client'

import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import type { DeviceFields } from './definition-draft'
import type {
  VirtualMachineNetworkList,
  VirtualMachineStoragePoolList,
  VirtualMachineVolumeList
} from '@/shared/contracts/virtual-machines'

// Keep manual entry available when the inventory is incomplete or still loading.
export const useDeviceSources = (hostId: string | undefined, fields: DeviceFields) => {
  const base = `/api/bff/virtual-machines/hosts/${encodeURIComponent(hostId ?? '')}`
  const network = useQuery({
    queryKey: ['virtual-machines', 'device-networks', hostId],
    queryFn: ({ signal }) => getBff<VirtualMachineNetworkList>(base + '/networks', signal),
    enabled: !!hostId && (fields.sourceType === 'network' || fields.sourceType === 'bridge'),
    retry: false
  })
  const pools = useQuery({
    queryKey: ['virtual-machines', 'device-pools', hostId],
    queryFn: ({ signal }) => getBff<VirtualMachineStoragePoolList>(base + '/storage-pools', signal),
    enabled: !!hostId && (fields.sourceType === 'volume' || fields.sourceType === 'file'),
    retry: false
  })
  const active = pools.data?.pools.filter(pool => pool.state === 'running') ?? []
  const currentFile = typeof fields.file === 'string' ? fields.file : ''
  const matchingPool =
    fields.sourceType === 'file'
      ? active.find(pool => {
          const path = pool.path?.replace(/\/$/, '')
          return !!path && currentFile.startsWith(path + '/') && !currentFile.slice(path.length + 1).includes('/')
        })
      : undefined
  const uuid = (fields.sourceType === 'file' ? matchingPool : active.find(pool => pool.name === fields.pool))?.uuid
  const volumes = useQuery({
    queryKey: ['virtual-machines', 'device-volumes', hostId, uuid],
    queryFn: ({ signal }) =>
      getBff<VirtualMachineVolumeList>(base + '/storage-pools/' + encodeURIComponent(uuid ?? '') + '/volumes', signal),
    enabled: !!hostId && !!uuid && (fields.sourceType === 'volume' || fields.sourceType === 'file'),
    retry: false
  })
  return {
    volumes: volumes.data?.volumes ?? [],
    poolUuid: uuid,
    matchedVolume: volumes.data?.volumes.find(
      volume => volume.name === (fields.sourceType === 'file' ? currentFile.split('/').at(-1) : fields.volume)
    ),
    bridges: [...new Set(network.data?.networks.flatMap(item => (item.bridge ? [item.bridge] : [])) ?? [])],
    network: network.data?.networks.map(item => item.name) ?? [],
    pool: active.map(pool => pool.name),
    volume: volumes.data?.volumes.map(item => item.name) ?? []
  }
}
