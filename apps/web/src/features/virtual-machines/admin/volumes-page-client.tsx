'use client'

import { useState } from 'react'
import { IconPlayerPlayFilled, IconPlayerStopFilled } from '@tabler/icons-react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { pagePath } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { HostName } from '@/shared/ui/host-name'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { MachineStateBadge } from '@/shared/ui/machine-state/machine-state-badge'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import { SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { BadgesSkeleton, BreadcrumbSkeleton, FieldsPanelSkeleton } from '../loading/vm-skeletons'
import { CapacityBreakdown } from './capacity-bar'
import { poolStateTone, poolViewHref, poolViews, type PoolView, poolPage } from './inventory-model'
import { DeactivatePoolsDialog, RemovePoolDialog, usePoolActions, type PoolTarget } from './pool-actions'
import { VolumesGrid } from './volumes-grid'
import type { VolumeUsers } from './volume-actions'
import type {
  HostReadStatus,
  VirtualMachineStoragePoolList,
  VirtualMachineVolumeList
} from '@/shared/contracts/virtual-machines'
import type { PageReadFailure } from '@/shared/model/streamed'

type Pool = VirtualMachineStoragePoolList['pools'][number]

/**
 * The volumes with their host. Undefined while they are read, and null while the pool is not running: libvirt lists
 * none then.
 */
type PoolVolumes = { host: HostReadStatus; volumes?: VirtualMachineVolumeList['volumes'] | null }

export type VolumesPageData = {
  hostName: string
  pool: Pool | null
  volumes: PoolVolumes
  /** The volumes could not be read. The pool shows without them. */
  volumesFailure?: PageReadFailure
  /** Machines using each volume, by volume name. Undefined while they are read. */
  users?: VolumeUsers
}

/** Allocation of the listed volumes, or null when the host could not list them all. */
const volumeAllocation = (list: PoolVolumes) =>
  !list.volumes || !list.host.available || list.host.stale
    ? null
    : list.volumes.reduce((total, volume) => total + (volume.allocationBytes ?? 0), 0)

const PoolOverview = ({ pool, data, outdated }: { pool: Pool; data: VolumesPageData; outdated: boolean }) => {
  const { hostName, volumes, volumesFailure } = data
  const t = useTranslations('virtualMachines.admin.volumes')
  const tPool = useTranslations('virtualMachines.admin.pools.grid')
  const { change, pending } = usePoolActions()
  const volumeCount = () => {
    if (volumes.volumes === undefined && !volumesFailure) return <Skeleton className='h-5 w-20' />
    if (!volumes.volumes || !volumes.host.available) return null
    return (
      <ResourceLink href={poolViewHref(pool, 'volumes')}>
        {t('page.volumeCount', { count: volumes.volumes.length })}
      </ResourceLink>
    )
  }
  const fields: DetailField[] = [
    {
      label: tPool('columns.host'),
      value: (
        <HostName
          hostId={pool.hostId}
          name={hostName}
        />
      )
    },
    { label: tPool('columns.type'), value: pool.type ? tPool(`type.${pool.type}`) : '—' },
    {
      label: tPool('columns.path'),
      value: pool.path ?? '—',
      code: pool.path !== null,
      copyValue: pool.path ?? undefined
    },
    {
      label: t('page.views.volumes'),
      value: volumeCount()
    },
    { label: t('uuid'), value: pool.uuid, code: true, copyValue: pool.uuid },
    {
      label: tPool('columns.autostart'),
      value: (
        <MutationSwitch
          aria-label={tPool('columns.autostart')}
          checked={pool.autostart}
          pending={pending}
          disabled={outdated}
          onCheckedChange={enabled => void change([pool], enabled ? 'autostartOn' : 'autostartOff')}
        />
      )
    }
  ]
  return (
    <>
      <Section
        surface='panel'
        title={t('poolTitle')}
      >
        <DetailFields fields={fields} />
      </Section>
      <Section
        surface='panel'
        title={t('page.capacity')}
      >
        <CapacityBreakdown
          pool={pool}
          volumeBytes={volumeAllocation(volumes)}
        />
      </Section>
    </>
  )
}

const PoolPowerButton = ({ pool, outdated }: { pool: Pool; outdated: boolean }) => {
  const t = useTranslations('virtualMachines.admin.pools.actions')
  const { change, pending } = usePoolActions()
  const [confirming, setConfirming] = useState(false)
  if (pool.state === 'inactive') {
    return (
      <Button
        type='button'
        size='sm'
        disabled={pending || outdated}
        onClick={() => void change([pool], 'activate')}
      >
        <IconPlayerPlayFilled className='size-4' />
        {t('activate')}
      </Button>
    )
  }
  return (
    <>
      <Button
        type='button'
        size='sm'
        variant='secondary'
        disabled={pending || outdated}
        onClick={() => setConfirming(true)}
      >
        <IconPlayerStopFilled className='size-4' />
        {t('deactivate')}
      </Button>
      <DeactivatePoolsDialog
        pools={confirming ? [pool] : null}
        onClose={() => setConfirming(false)}
      />
    </>
  )
}

const PoolDangerZone = ({ pool, hostName, outdated }: { pool: Pool; hostName: string; outdated: boolean }) => {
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
          disabled={active || outdated}
          onClick={() => setConfirming(pool)}
        >
          {t('action')}
        </Button>
      </SettingsItem>
      <RemovePoolDialog
        pool={confirming}
        hostName={hostName}
        onClose={() => setConfirming(null)}
        onRemoved={() => router.replace(pagePath('/admin/virtual-machines/storage-pools'))}
      />
    </SettingsSection>
  )
}

/** One storage pool: its state, capacity and settings on Overview, and its volumes on their own tab. */
export const VolumesPageClient = ({
  data,
  outdated = false,
  poolUuid,
  view = 'overview',
  loading = false,
  requestId
}: {
  data?: VolumesPageData
  /** The pool is from the list that led here: it shows, and what changes it waits for the server. */
  outdated?: boolean
  poolUuid?: string
  view?: PoolView
  loading?: boolean
  requestId?: string
}) => {
  const t = useTranslations('virtualMachines.admin.volumes.page')
  const tPool = useTranslations('virtualMachines.admin.pools.grid')
  const failed = !loading && !data
  const refresh = useInventoryRefresh(data)
  const searchParams = useSearchParams()
  const pool = data?.pool ?? null
  // A host that is away has no pool to show, so its volumes are unknown and nothing reads them.
  const volumes = data && !pool ? null : data?.volumes.volumes
  const params = useParams<{ hostId?: string; poolUuid?: string }>()
  // While the pool loads its tabs still link from the address.
  const tabTarget =
    loading && params.hostId && params.poolUuid ? { hostId: params.hostId, uuid: params.poolUuid } : null
  const placeholder =
    loading && !pool
      ? {
          title: <PageTitleSkeleton />,
          badges: <BadgesSkeleton count={3} />,
          meta: <Skeleton className='h-4 w-56 max-w-full' />,
          action: <Skeleton className='h-8 w-20' />
        }
      : null
  const name = pool?.name ?? poolUuid ?? t('title')
  const overviewTarget = pool ?? tabTarget
  return (
    <StandardPage
      gridToolbar={view === 'volumes'}
      className='gap-2'
    >
      <CompactPageHeader
        page={view === 'overview' ? poolPage : `${poolPage}/${view}`}
        resource={placeholder ? <BreadcrumbSkeleton /> : name}
        title={placeholder?.title ?? name}
        leading={
          <ResourceTile
            type='storagePool'
            size='page'
          />
        }
        badges={
          pool ? (
            <>
              <MachineStateBadge
                tone={poolStateTone(pool.state)}
                label={tPool(`state.${pool.state}`)}
                stale={data?.volumes.host.stale}
              />
              {pool.type ? <Badge variant='neutral'>{tPool(`type.${pool.type}`)}</Badge> : null}
              {pool.autostart ? <Badge variant='neutral'>{tPool('columns.autostart')}</Badge> : null}
            </>
          ) : (
            placeholder?.badges
          )
        }
        meta={
          pool && data ? (
            <span className='flex flex-wrap gap-x-2'>
              <HostName
                hostId={pool.hostId}
                name={data.hostName}
              />
              {pool.path ? <span className='font-mono'>· {pool.path}</span> : null}
            </span>
          ) : (
            placeholder?.meta
          )
        }
        actions={
          pool ? (
            <PoolPowerButton
              pool={pool}
              outdated={outdated}
            />
          ) : (
            placeholder?.action
          )
        }
        breadcrumbRefresh={
          <PlatformPageRefreshButton
            disabled={loading || outdated}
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
            {overviewTarget ? (
              <ResourceNavigation
                label={t('sections')}
                preserveScroll
                items={poolViews.map(item => ({
                  id: item,
                  label: t(`views.${item}`),
                  href: poolViewHref(overviewTarget, item),
                  current: view === item
                }))}
              />
            ) : null}
            {view === 'overview' && loading && !pool ? (
              <>
                <FieldsPanelSkeleton
                  fields={8}
                  titleWidth='w-24'
                />
                <FieldsPanelSkeleton
                  fields={1}
                  titleWidth='w-28'
                />
              </>
            ) : null}
            {view === 'overview' && pool && data ? (
              <>
                <PoolOverview
                  pool={pool}
                  data={data}
                  outdated={outdated}
                />
                <PoolDangerZone
                  pool={pool}
                  hostName={data.hostName}
                  outdated={outdated}
                />
              </>
            ) : null}
            {view === 'volumes' && data?.volumesFailure ? (
              <PageLoadFailure
                requestId={data.volumesFailure.requestId}
                title={t('loadFailureTitle')}
                description={t('loadFailureDescription')}
              />
            ) : null}
            {view === 'volumes' && !data?.volumesFailure ? (
              <VolumesGrid
                volumes={volumes ?? null}
                pool={pool}
                users={data?.users}
                loading={volumes === undefined}
                initialSearch={searchParams.get('volume') ?? ''}
              />
            ) : null}
          </>
        )}
      </PageContent>
    </StandardPage>
  )
}
