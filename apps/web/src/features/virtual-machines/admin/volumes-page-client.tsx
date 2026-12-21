'use client'

import { useState } from 'react'
import { IconPlayerPlay, IconPlayerStop } from '@tabler/icons-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { MachineStateBadge } from '@/shared/ui/machine-state/machine-state-badge'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { PlatformDetailPanel } from '@/shared/ui/platform/platform-detail-panel'
import { SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { CapacityBreakdown } from './capacity-bar'
import { poolStateTone } from './inventory-model'
import { DeactivatePoolsDialog, RemovePoolDialog, usePoolActions, type PoolTarget } from './pool-actions'
import { VolumesGrid } from './volumes-grid'
import type { VirtualMachineStoragePoolList, VirtualMachineVolumeList } from '@/shared/contracts/virtual-machines'

type Pool = VirtualMachineStoragePoolList['pools'][number]

export type VolumesPageData = {
  hostName: string
  pool: Pool | null
  volumes: VirtualMachineVolumeList
  /** Machines using each volume, by volume name. */
  users?: Record<string, string[]>
}

const PoolOverview = ({
  pool,
  hostName,
  volumeBytes
}: {
  pool: Pool
  hostName: string
  volumeBytes: number | null
}) => {
  const t = useTranslations('virtualMachines.admin.volumes')
  const tPool = useTranslations('virtualMachines.admin.pools.grid')
  const { change, pending } = usePoolActions()
  const fields: DetailField[] = [
    { label: tPool('columns.host'), value: hostName },
    { label: tPool('columns.type'), value: pool.type ? tPool(`type.${pool.type}`) : '—' },
    {
      label: tPool('columns.path'),
      value: pool.path ?? '—',
      code: pool.path !== null,
      copyValue: pool.path ?? undefined
    },
    { label: t('uuid'), value: pool.uuid, code: true, copyValue: pool.uuid },
    {
      label: tPool('columns.autostart'),
      value: (
        <Switch
          aria-label={tPool('columns.autostart')}
          checked={pool.autostart}
          disabled={pending}
          onCheckedChange={enabled => void change([pool], enabled ? 'autostartOn' : 'autostartOff')}
        />
      )
    }
  ]
  return (
    <PlatformDetailPanel title={t('poolTitle')}>
      <DetailFields fields={fields} />
      <div className='border-t border-surface-border/60 pt-4'>
        <CapacityBreakdown
          pool={pool}
          volumeBytes={volumeBytes}
        />
      </div>
    </PlatformDetailPanel>
  )
}

const PoolPowerButton = ({ pool }: { pool: Pool }) => {
  const t = useTranslations('virtualMachines.admin.pools.actions')
  const { change, pending } = usePoolActions()
  const [confirming, setConfirming] = useState(false)
  if (pool.state === 'inactive') {
    return (
      <Button
        type='button'
        variant='secondary'
        disabled={pending}
        onClick={() => void change([pool], 'activate')}
      >
        <IconPlayerPlay className='size-4' />
        {t('activate')}
      </Button>
    )
  }
  return (
    <>
      <Button
        type='button'
        variant='secondary'
        disabled={pending}
        onClick={() => setConfirming(true)}
      >
        <IconPlayerStop className='size-4' />
        {t('deactivate')}
      </Button>
      <DeactivatePoolsDialog
        pools={confirming ? [pool] : null}
        onClose={() => setConfirming(false)}
      />
    </>
  )
}

const PoolDangerZone = ({ pool, hostName }: { pool: Pool; hostName: string }) => {
  const t = useTranslations('virtualMachines.admin.pools.remove')
  const router = useRouter()
  const [confirming, setConfirming] = useState<PoolTarget | null>(null)
  const active = pool.state !== 'inactive'
  return (
    <SettingsSection
      title={t('title')}
      tone='danger'
    >
      <SettingsItem
        title={t('action')}
        description={active ? t('activeDescription') : t('settingDescription', { name: pool.name })}
      >
        <Button
          type='button'
          variant='danger'
          size='sm'
          disabled={active}
          onClick={() => setConfirming(pool)}
        >
          {t('action')}
        </Button>
      </SettingsItem>
      <RemovePoolDialog
        pool={confirming}
        hostName={hostName}
        onClose={() => setConfirming(null)}
        onRemoved={() => router.replace('/virtual-machines/storage-pools')}
      />
    </SettingsSection>
  )
}

/** Allocation of the listed volumes, or null when the host could not list them all. */
const volumeAllocation = (list: VirtualMachineVolumeList) =>
  !list.host.available || list.host.stale
    ? null
    : list.volumes.reduce((total, volume) => total + (volume.allocationBytes ?? 0), 0)

/** One storage pool: its state and capacity, its settings and actions, and its volumes. */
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
  const tPool = useTranslations('virtualMachines.admin.pools.grid')
  const navigation = useTranslations('shell.navigation')
  const failed = !loading && !data
  const refresh = useInventoryRefresh(data)
  const searchParams = useSearchParams()
  const pool = data?.pool ?? null
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <PageHeader
        section={{ label: navigation('groups.virtualMachines') }}
        trail={[{ label: t('section'), href: '/virtual-machines/storage-pools' }]}
        title={pool?.name ?? poolUuid ?? t('title')}
        badges={
          pool ? (
            <MachineStateBadge
              tone={poolStateTone(pool.state)}
              label={tPool(`state.${pool.state}`)}
              stale={data?.volumes.host.stale}
            />
          ) : undefined
        }
        meta={
          pool ? (
            <>
              {pool.type ? <Badge variant='neutral'>{tPool(`type.${pool.type}`)}</Badge> : null}
              {pool.autostart ? <Badge variant='neutral'>{tPool('columns.autostart')}</Badge> : null}
            </>
          ) : undefined
        }
        actions={pool ? <PoolPowerButton pool={pool} /> : undefined}
        breadcrumbRefresh={
          <PlatformPageRefreshButton
            disabled={loading}
            isRefreshing={refresh.isRefreshing}
            refreshResult={refresh.refreshResult}
            onRefresh={refresh.onRefresh}
          />
        }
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
            {pool && data ? (
              <>
                <PoolOverview
                  pool={pool}
                  hostName={data.hostName}
                  volumeBytes={volumeAllocation(data.volumes)}
                />
              </>
            ) : null}
            <VolumesGrid
              volumes={data?.volumes.volumes ?? []}
              pool={pool}
              users={data?.users}
              loading={loading}
              initialSearch={searchParams.get('volume') ?? ''}
            />
            {pool && data ? (
              <PoolDangerZone
                pool={pool}
                hostName={data.hostName}
              />
            ) : null}
          </>
        )}
      </PageContent>
    </StandardPage>
  )
}
