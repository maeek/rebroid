'use client'

import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { MachineStateBadge } from '@/shared/ui/machine-state/machine-state-badge'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { CapacityBar } from './capacity-bar'
import { poolStateTone } from './inventory-model'
import { VolumesGrid } from './volumes-grid'
import type { VirtualMachineStoragePoolList, VirtualMachineVolumeList } from '@/shared/contracts/virtual-machines'

type Pool = VirtualMachineStoragePoolList['pools'][number]

export type VolumesPageData = { hostName: string; pool: Pool | null; volumes: VirtualMachineVolumeList }

const PoolSection = ({ pool, hostName }: { pool: Pool; hostName: string }) => {
  const t = useTranslations('virtualMachines.admin.volumes')
  const tPool = useTranslations('virtualMachines.admin.pools.grid')
  const fields: DetailField[] = [
    { label: tPool('columns.host'), value: hostName },
    { label: tPool('columns.type'), value: pool.type ? tPool(`type.${pool.type}`) : '—' },
    {
      label: tPool('columns.path'),
      value: pool.path ?? '—',
      code: pool.path !== null,
      copyValue: pool.path ?? undefined
    },
    {
      label: tPool('columns.state'),
      value: (
        <MachineStateBadge
          tone={poolStateTone(pool.state)}
          label={tPool(`state.${pool.state}`)}
        />
      )
    },
    { label: tPool('columns.autostart'), value: tPool(pool.autostart ? 'yes' : 'no') },
    {
      label: tPool('columns.capacity'),
      value: (
        <CapacityBar
          capacityBytes={pool.capacityBytes}
          allocationBytes={pool.allocationBytes}
          availableBytes={pool.availableBytes}
        />
      )
    }
  ]
  return (
    <Section
      surface='panel'
      title={t('poolTitle')}
    >
      <DetailFields fields={fields} />
    </Section>
  )
}

/** One storage pool and its volumes. Read-only. */
export const VolumesPageClient = ({
  data,
  poolUuid,
  loading = false,
  requestId
}: {
  data?: VolumesPageData
  poolUuid?: string
  loading?: boolean
  requestId?: string
}) => {
  const t = useTranslations('virtualMachines.admin.volumes.page')
  const failed = !loading && !data
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        section={{ label: t('section'), href: '/virtual-machines/storage-pools' }}
        title={data?.pool?.name ?? poolUuid ?? t('title')}
        description={data ? t('description', { host: data.hostName }) : t('title')}
      />
      <PageContent>
        {failed ? (
          <PageLoadFailure
            requestId={requestId}
            title={t('loadFailureTitle')}
            description={t('loadFailureDescription')}
          />
        ) : (
          <>
            {data ? <HostReadStatusNotices hosts={[data.volumes.host]} /> : null}
            {data?.pool ? (
              <PoolSection
                pool={data.pool}
                hostName={data.hostName}
              />
            ) : null}
            <VolumesGrid
              volumes={data?.volumes.volumes ?? []}
              loading={loading}
            />
          </>
        )}
      </PageContent>
    </StandardPage>
  )
}
