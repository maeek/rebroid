'use client'

import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import {
  DataGridDetailsFailed,
  DataGridDetailsItem,
  DataGridDetailsList,
  DataGridDetailsLoading,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { useDetailsRead } from '@/shared/ui/data-grid/use-details-read'
import { CapacityBreakdown } from './capacity-bar'
import type { VirtualMachineStoragePoolList, VirtualMachineVolumeList } from '@/shared/contracts/virtual-machines'

/** How full the storage is, and the volumes that take the most of it. */
export const PoolDetails = ({ pool }: { pool: VirtualMachineStoragePoolList['pools'][number] }) => {
  const t = useTranslations('virtualMachines.admin.volumes.grid')
  const tDetails = useTranslations('virtualMachines.admin.pools.rowDetails')
  const formatters = useFormatters()
  const readable = pool.state === 'running' || pool.state === 'degraded'
  const { data, failed } = useDetailsRead<VirtualMachineVolumeList>(
    readable
      ? `/api/bff/virtual-machines/hosts/${encodeURIComponent(pool.hostId)}/storage-pools/${encodeURIComponent(pool.uuid)}/volumes`
      : null,
    `${pool.state}:${pool.allocationBytes}`
  )
  const volumes = data?.volumes.toSorted((a, b) => (b.allocationBytes ?? 0) - (a.allocationBytes ?? 0))
  const size = (bytes: number | null) => (bytes === null ? null : formatters.bytes(bytes))
  return (
    <>
      <CapacityBreakdown
        pool={pool}
        volumeBytes={volumes ? volumes.reduce((sum, volume) => sum + (volume.allocationBytes ?? 0), 0) : null}
      />
      <DataGridDetailsSection title={tDetails('largestVolumes')}>
        {readable ? null : <p className='text-sm text-foreground-muted'>{t('unknownDescription')}</p>}
        {readable && !volumes && !failed ? <DataGridDetailsLoading rows={4} /> : null}
        {failed ? <DataGridDetailsFailed /> : null}
        {volumes?.length === 0 ? <p className='text-sm text-foreground-muted'>{t('emptyDescription')}</p> : null}
        {volumes?.length ? (
          <DataGridDetailsList items={volumes}>
            {volume => (
              <DataGridDetailsItem
                key={volume.name}
                detail={
                  [
                    volume.format,
                    volume.capacityBytes === null
                      ? null
                      : tDetails('capacity', { size: formatters.bytes(volume.capacityBytes) })
                  ]
                    .filter(Boolean)
                    .join(' · ') || null
                }
                aside={<span className='tabular-nums'>{size(volume.allocationBytes)}</span>}
              >
                {volume.name}
              </DataGridDetailsItem>
            )}
          </DataGridDetailsList>
        ) : null}
      </DataGridDetailsSection>
    </>
  )
}
