import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Visible } from '@/components/ui/visible'
import { isSupportedLocale } from '@/i18n/locales'
import { cn } from '@/lib/utils'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { DataGridEmpty, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { createDockerHostColumn } from './docker-host-column'
import { ResourceFlagPill } from './resource-flag-pill'
import { volumeHref, volumeSizeSummary } from './runtime-volumes-section-model'
import type { PlatformTranslator } from './platform-translator'
import type { OnDockerHost, PlatformVolume } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const VolumeNameCell = ({ volume, showManaged }: { volume: OnDockerHost<PlatformVolume>; showManaged: boolean }) => {
  const t = useTranslations('platform.inventory.flags')
  return (
    <div className='flex min-w-0 flex-col gap-1.5'>
      <Tooltip>
        <TooltipTrigger asChild>
          <ResourceLink
            href={volumeHref(volume)}
            className='block min-w-0 whitespace-normal break-words font-medium'
          >
            {volume.name}
          </ResourceLink>
        </TooltipTrigger>
        <TooltipContent className='max-w-sm break-all'>{volume.name}</TooltipContent>
      </Tooltip>
      <Visible when={showManaged && volume.managed}>
        <div className='flex flex-wrap items-center gap-2'>
          <ResourceFlagPill tone='primary'>{t('managed')}</ResourceFlagPill>
        </div>
      </Visible>
    </div>
  )
}

const VolumeDeviceCell = ({ volume }: { volume: PlatformVolume }) => {
  const t = useTranslations('platform.volumes')
  if (!volume.applicationId) return <span className='text-sm text-foreground-muted'>{t('untracked')}</span>
  const profile = volume.profile ? t('profile', { name: volume.profile }) : t('defaultProfile')
  if (volume.orphaned) {
    return (
      <div className='grid min-w-0 gap-1'>
        <Tooltip>
          <TooltipTrigger asChild>
            <ResourceFlagPill
              tone='warning'
              className='w-fit'
            >
              {t('removedDevice')}
            </ResourceFlagPill>
          </TooltipTrigger>
          <TooltipContent className='max-w-sm break-all'>
            {t('dataKeptFrom', { id: volume.applicationId })}
          </TooltipContent>
        </Tooltip>
        <span className='truncate text-xs text-foreground-muted'>{t('profileDataKept', { profile })}</span>
      </div>
    )
  }
  // The volume name already carries the device ID, so the row shows the device by name only.
  return (
    <div className='grid min-w-0 gap-1'>
      <ResourceLink
        href={resourceMachineHref(volume.labels, volume.applicationId)}
        title={volume.applicationId}
        className='whitespace-normal break-words font-medium'
      >
        {volume.applicationName || t('openDevice')}
      </ResourceLink>
      <span className='truncate text-xs text-foreground-muted'>{profile}</span>
    </div>
  )
}

type VolumeSizeStatus = ReturnType<typeof volumeSizeSummary>['status']

type SizeKey =
  | 'measured'
  | 'updating'
  | 'notMeasured'
  | 'measuring'
  | 'couldNotMeasure'
  | 'unavailable'
  | 'updatingHint'
  | 'pendingHint'
  | 'unavailableHint'
  | 'notMeasuredHint'

/** What each size state means, shown on hover, and the label for a size that has no value yet. */
const sizeStates: Record<VolumeSizeStatus, { prefix?: SizeKey; unsized: SizeKey; hint: SizeKey | null }> = {
  current: { prefix: 'measured', unsized: 'notMeasured', hint: null },
  updating: { prefix: 'updating', unsized: 'measuring', hint: 'updatingHint' },
  pending: { unsized: 'measuring', hint: 'pendingHint' },
  failed: { unsized: 'couldNotMeasure', hint: null },
  unavailable: { unsized: 'unavailable', hint: 'unavailableHint' },
  unmeasured: { unsized: 'notMeasured', hint: 'notMeasuredHint' }
}

const SizeHint = ({ hint, children }: { hint: string | null; children: ReactNode }) =>
  hint ? (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className='max-w-xs break-words'>{hint}</TooltipContent>
    </Tooltip>
  ) : (
    children
  )

const VolumeSizeCell = ({ volume }: { volume: PlatformVolume }) => {
  const t = useTranslations('platform.volumes.size')
  const locale = useLocale()
  const { value, status, measuredAt, failureReason } = volumeSizeSummary(
    volume.size,
    isSupportedLocale(locale) ? locale : undefined
  )
  const state = sizeStates[status]
  const prefix = state.prefix ? t(state.prefix) : null
  const unsized = t(state.unsized)
  const hint = state.hint ? t(state.hint) : null
  const failed = status === 'failed'
  const shownHint = failed ? t('failedHint', { reason: failureReason ?? t('failedReasonFallback') }) : hint
  if (value === null) {
    return (
      <SizeHint hint={shownHint}>
        <span className={cn('text-sm', failed ? 'text-warning' : 'text-foreground-muted')}>{unsized}</span>
      </SizeHint>
    )
  }
  return (
    <div className='grid min-w-0 gap-0.5'>
      <span className='text-sm tabular-nums text-foreground'>{value}</span>
      <SizeHint hint={shownHint}>
        {failed ? (
          <span className='text-xs text-warning'>{t('couldNotMeasureAgain')}</span>
        ) : (
          <span className='flex min-w-0 items-center gap-1 text-xs text-foreground-muted'>
            {prefix}
            <DataGridTime
              value={measuredAt}
              className='text-xs'
            />
          </span>
        )}
      </SizeHint>
    </div>
  )
}

/**
 * `showManaged` is off while the list is already scoped to Rebroid-managed volumes, and `showHost` on while it covers
 * more than one host.
 */
export const createVolumeColumns = (
  t: PlatformTranslator,
  { showManaged = true, showHost = false }: { showManaged?: boolean; showHost?: boolean } = {}
): DataGridColumnDef<OnDockerHost<PlatformVolume>>[] => [
  {
    id: 'name',
    accessorFn: volume => volume.name,
    header: t('volumes.columns.volume'),
    size: 320,
    meta: { label: t('volumes.columns.volume'), mobile: 'title', skeleton: { kind: 'stacked' } },
    cell: ({ row }) => (
      <VolumeNameCell
        volume={row.original}
        showManaged={showManaged}
      />
    )
  },
  ...(showHost ? [createDockerHostColumn<PlatformVolume>(t)] : []),
  {
    id: 'applicationId',
    accessorFn: volume => volume.applicationName ?? volume.applicationId ?? '',
    header: t('volumes.columns.device'),
    size: 224,
    meta: {
      label: t('volumes.columns.device'),
      mobile: 'subtitle',
      skeleton: { kind: 'stacked', primaryWidth: 'w-[68%]' }
    },
    cell: ({ row }) => <VolumeDeviceCell volume={row.original} />
  },
  {
    id: 'sizeBytes',
    accessorFn: volume => volume.size.bytes ?? -1,
    header: t('volumes.columns.size'),
    size: 160,
    meta: { label: t('volumes.columns.size'), mobile: 'trailing', skeleton: { kind: 'stacked', primaryWidth: 'w-16' } },
    // Sizes are measured only on Rebroid's own host.
    cell: ({ row }) =>
      isLocalDockerHost(row.original.hostId) ? <VolumeSizeCell volume={row.original} /> : <DataGridEmpty />
  },
  {
    id: 'containers',
    accessorFn: volume => volume.containers.length,
    header: t('volumes.columns.mountedBy'),
    size: 240,
    meta: { label: t('volumes.columns.mountedBy'), mobile: 'hidden', skeleton: { kind: 'text', width: 'w-[70%]' } },
    cell: ({ row }) => (
      <div className='flex flex-wrap gap-1 text-sm text-foreground-muted'>
        {row.original.containers.length > 0
          ? row.original.containers.map(container => (
              <ResourceLink
                key={container.id}
                href={containerResourceHref({ hostId: row.original.hostId, id: container.id })}
                className='max-w-full whitespace-normal break-words'
              >
                {container.name}
              </ResourceLink>
            ))
          : t('inventory.none')}
      </div>
    )
  },
  {
    id: 'driver',
    accessorFn: volume => volume.driver,
    header: t('volumes.columns.driver'),
    size: 112,
    meta: { label: t('volumes.columns.driver'), mobile: 'hidden', skeleton: { kind: 'text', width: 'w-14' } },
    cell: ({ row }) => <span className='text-sm text-foreground-muted'>{row.original.driver}</span>
  },
  {
    id: 'createdAt',
    accessorFn: volume => volume.createdAt ?? '',
    header: t('volumes.columns.created'),
    size: 144,
    meta: { label: t('volumes.columns.created'), mobile: 'hidden', skeleton: { kind: 'text', width: 'w-24' } },
    cell: ({ row }) => <DataGridTime value={row.original.createdAt} />
  }
]
