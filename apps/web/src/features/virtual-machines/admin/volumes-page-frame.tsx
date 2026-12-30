'use client'

import { useMemo } from 'react'
import { useParams } from 'next/navigation'
import { useRouteSection } from '@/hooks/use-route-section'
import { useSectionRefresh } from '@/hooks/use-section-refresh'
import { useStreamed } from '@/hooks/use-streamed'
import { storagePoolsPage } from './inventory-model'
import { useKnownInventoryItem } from './known-inventory'
import { VolumesPageClient, type VolumesPageData } from './volumes-page-client'
import type { VolumeUsers } from './volume-actions'
import type { VolumeRow } from './volumes-grid'
import type { HostReadStatus, VirtualMachineStoragePoolList } from '@/shared/contracts/virtual-machines'
import type { PageRead, Streamed } from '@/shared/model/streamed'

/** Shows the section of the pool that the address names, and stays mounted while that changes. */
export const VolumesPageFrame = ({
  host,
  pool = null,
  parts,
  poolUuid,
  requestId
}: {
  host?: HostReadStatus
  pool?: VolumesPageData['pool']
  parts?: { volumes: Streamed<PageRead<VolumeRow[] | null>>; users: Streamed<VolumeUsers> }
  poolUuid: string
  requestId?: string
}) => {
  const view = useRouteSection<'volumes'>(['volumes'])
  useSectionRefresh(view)
  const { data: read, current: volumesRead } = useStreamed(parts?.volumes)
  const { data: users, current: usersRead } = useStreamed(parts?.users)
  const data = useMemo<VolumesPageData | undefined>(
    () =>
      host && {
        hostName: host.name,
        pool,
        volumes: { host, volumes: read?.ok ? read.data : undefined },
        volumesFailure: read && !read.ok ? read.failure : undefined,
        users
      },
    [host, pool, read, users]
  )
  return (
    <VolumesPageClient
      data={data}
      reading={parts && !(volumesRead && usersRead)}
      poolUuid={poolUuid}
      requestId={requestId}
      view={view}
    />
  )
}

/** The pool's page before its first read, on the section the address names, with the pool where its list has it. */
export const VolumesPageLoading = () => {
  const view = useRouteSection<'volumes'>(['volumes'])
  const { hostId, poolUuid } = useParams<{ hostId?: string; poolUuid?: string }>()
  const known = useKnownInventoryItem<VirtualMachineStoragePoolList, VolumesPageData>(
    storagePoolsPage,
    hostId,
    list => {
      const pool = list.pools.find(candidate => candidate.uuid === poolUuid)
      return pool && { hostName: list.host.name, pool, volumes: { host: list.host } }
    }
  )
  return (
    <VolumesPageClient
      data={known}
      loading={!known}
      outdated={known !== undefined}
      poolUuid={poolUuid}
      view={view}
    />
  )
}
