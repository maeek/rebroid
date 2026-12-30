'use client'

import type { ReactNode } from 'react'
import { storagePlaceIds, type StoragePlaceId } from '@rebroid/core/contracts/storage-values'
import { IconChevronRight, IconExternalLink } from '@tabler/icons-react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Meter, usageTone } from '@/components/ui/meter'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { formatBytes } from '@/lib/format-bytes'
import { docsHref } from '@/shared/model/docs-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { pagePath } from '@/shared/navigation/path'
import { SettingsBlock, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { StorageDisk, StoragePlace, StorageState, StorageVolumeGroup } from '@rebroid/core/contracts/storage'

const movingHref = docsHref('configuration#where-data-is-kept')

const useBytes = () => {
  const locale = useLocale()
  return (bytes: number) => formatBytes(bytes, { precision: 'compact', locale })
}

/** A path of the host, with room to wrap where it is long. */
const HostPath = ({ path, name }: { path: string; name: string }) => {
  const t = useTranslations('platformStorage')
  return (
    <span className='mt-0.5 flex min-w-0 items-center gap-1'>
      <code className='min-w-0 font-mono text-xs wrap-anywhere text-foreground'>{path}</code>
      <CopyButton
        value={path}
        label={t('copyPath', { name })}
        iconOnly
        size='icon-sm'
        variant='ghost'
        className='-my-1.5 shrink-0'
      />
    </span>
  )
}

const Amount = ({ children }: { children: ReactNode }) => (
  <span className='text-sm tabular-nums touch:text-base'>{children}</span>
)

const isShort = (disk: StorageDisk) => disk.freeBytes < disk.minimumBytes

/** What of Rebroid lies on a disk, by name. */
const usePlacesOn = (state: StorageState | null) => {
  const t = useTranslations('platformStorage.places')
  return (disk: StorageDisk) =>
    (state?.places ?? [])
      .filter(({ diskId }) => diskId === disk.id)
      .map(({ id }) => t(`${id}.title`))
      .join(', ')
}

/** Says that new work is refused because a disk is nearly full. It concerns all of Rebroid, so it leads the page. */
export const ShortDisksNotice = ({ state }: { state: StorageState | null }) => {
  const t = useTranslations('platformStorage.disks')
  const bytes = useBytes()
  const placesOn = usePlacesOn(state)
  const disks = state?.disks ?? []
  const short = disks.filter(isShort)
  if (!short.length) return null
  return (
    <Notice
      tone='danger'
      title={t('shortTitle')}
      description={t('short')}
    >
      <ul className='text-foreground-muted'>
        {short.map(disk => (
          <li key={disk.id}>
            {t(disks.length > 1 ? 'shortNamedDisk' : 'shortDisk', {
              names: placesOn(disk),
              free: bytes(disk.freeBytes),
              minimum: bytes(disk.minimumBytes)
            })}
          </li>
        ))}
      </ul>
    </Notice>
  )
}

/** How full each disk is, and what of Rebroid lies on it when there are several. */
export const DisksSection = ({ state }: { state: StorageState | null }) => {
  const t = useTranslations('platformStorage')
  const bytes = useBytes()
  const placesOn = usePlacesOn(state)
  if (state && state.disks.length === 0) return null
  return (
    <SettingsSection
      title={t('disks.title', { count: state?.disks.length ?? 1 })}
      description={t('disks.description')}
    >
      {state ? (
        state.disks.map(disk => {
          const usedBytes = disk.totalBytes - disk.freeBytes
          const share = disk.totalBytes ? usedBytes / disk.totalBytes : 0
          const names = placesOn(disk)
          return (
            <SettingsBlock
              key={disk.id}
              className='grid gap-2'
            >
              <div className='flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm'>
                <span className='font-medium tabular-nums'>{t('disks.free', { free: bytes(disk.freeBytes) })}</span>
                <span className='text-foreground-muted tabular-nums'>
                  {t('disks.used', { used: bytes(usedBytes), total: bytes(disk.totalBytes) })}
                </span>
              </div>
              <Meter
                value={share}
                label={names}
                valueText={t('disks.used', { used: bytes(usedBytes), total: bytes(disk.totalBytes) })}
                tone={isShort(disk) ? 'danger' : usageTone(share)}
              />
              {state.disks.length > 1 ? (
                <p className='text-xs text-foreground-muted touch:text-sm'>{t('disks.holds', { names })}</p>
              ) : null}
            </SettingsBlock>
          )
        })
      ) : (
        <SettingsBlock className='grid gap-2'>
          <div className='flex justify-between'>
            <Skeleton className='h-5 w-24' />
            <Skeleton className='h-5 w-36' />
          </div>
          <Skeleton className='h-1.5 w-full rounded-full' />
        </SettingsBlock>
      )}
    </SettingsSection>
  )
}

const PlaceSize = ({ size }: { size: StoragePlace['size'] }) => {
  const t = useTranslations('platformStorage.sizes')
  const bytes = useBytes()
  if (size.state === 'measured') return <Amount>{bytes(size.bytes)}</Amount>
  return <span className='text-xs text-foreground-muted touch:text-sm'>{t(size.state)}</span>
}

const PlaceRow = ({ id, place }: { id: StoragePlaceId; place: StoragePlace | null }) => {
  const t = useTranslations('platformStorage')
  const name = t(`places.${id}.title`)
  const holder = place?.holder
  return (
    <SettingsItem
      title={name}
      description={
        <>
          <p>{t(`places.${id}.description`)}</p>
          {place ? null : <Skeleton className='mt-1.5 h-4 w-72 max-w-full' />}
          {holder && 'hostPath' in holder ? (
            <HostPath
              path={holder.hostPath}
              name={name}
            />
          ) : null}
          {place && holder?.type === 'server' ? (
            <HostPath
              path={place.path}
              name={name}
            />
          ) : null}
          {place && holder?.type === 'unknown' ? <p>{t('holders.unknown', { path: place.path })}</p> : null}
          {place && holder?.type === 'container' ? (
            <p className='text-danger'>{t('holders.container', { path: place.path })}</p>
          ) : null}
        </>
      }
    >
      {place ? <PlaceSize size={place.size} /> : <Skeleton className='h-5 w-14' />}
    </SettingsItem>
  )
}

/** Rebroid's own files. Which places there are is known before anything is read. */
export const PlacesSection = ({ state }: { state: StorageState | null }) => {
  const t = useTranslations('platformStorage')
  return (
    <SettingsSection
      title={t('places.title')}
      description={t('places.description')}
      actions={
        <Button
          asChild
          variant='outline'
          size='sm'
        >
          <a
            href={movingHref}
            target='_blank'
            rel='noreferrer'
          >
            {t('places.move')}
            <IconExternalLink
              aria-hidden
              className='size-4'
            />
          </a>
        </Button>
      }
    >
      {storagePlaceIds.map(id => {
        const place = state?.places.find(candidate => candidate.id === id) ?? null
        // Two of them can be one folder. It then shows once.
        return state && !place ? null : (
          <PlaceRow
            key={id}
            id={id}
            place={place}
          />
        )
      })}
    </SettingsSection>
  )
}

const volumeTexts = { android: 'android', 'container-workspace': 'workspace' } as const

const volumeTextOf = (kind: string | null) => {
  if (kind === null) return 'other'
  return Object.hasOwn(volumeTexts, kind) ? volumeTexts[kind as keyof typeof volumeTexts] : 'machine'
}

const VolumeGroupRow = ({ group }: { group: StorageVolumeGroup }) => {
  const t = useTranslations('platformStorage.volumes')
  const bytes = useBytes()
  const text = volumeTextOf(group.kind)
  const known = group.count > group.unmeasured
  return (
    <SettingsItem
      title={t(`${text}.title`)}
      description={
        <>
          <p>{t(`${text}.description`)}</p>
          <p className='tabular-nums'>
            {t('count', { count: group.count })}
            {known && group.unmeasured > 0 ? ` ${t('unmeasured', { count: group.unmeasured })}` : null}
          </p>
        </>
      }
    >
      <Amount>{known ? bytes(group.bytes) : t('unknownSize')}</Amount>
    </SettingsItem>
  )
}

/** What containers keep: the profiles of devices, the files of workspaces and every other volume. */
export const VolumesSection = ({ state }: { state: StorageState | null }) => {
  const t = useTranslations('platformStorage')
  const { isFeatureEnabled } = useFeatureFlags()
  if (state?.engineUnavailable === 'feature_unsupported') return null
  const engine = state?.engine
  return (
    <SettingsSection
      title={t('volumes.title')}
      description={t('volumes.description')}
      actions={
        isFeatureEnabled('feature.docker') ? (
          <Button
            asChild
            variant='outline'
            size='sm'
          >
            <Link href={pagePath('/admin/docker/volumes')}>
              {t('volumes.open')}
              <IconChevronRight
                aria-hidden
                className='size-4'
              />
            </Link>
          </Button>
        ) : null
      }
      notice={
        state && !engine ? (
          <Notice
            tone='warning'
            title={t('volumes.unavailable')}
          />
        ) : null
      }
    >
      {state && !engine ? null : (
        <SettingsItem
          title={t('volumes.root.title')}
          description={
            <>
              <p>{t('volumes.root.description')}</p>
              {state ? null : <Skeleton className='mt-1.5 h-4 w-40' />}
              {engine?.dataRoot ? (
                <HostPath
                  path={engine.dataRoot}
                  name={t('volumes.root.title')}
                />
              ) : null}
            </>
          }
        />
      )}
      {engine?.volumes
        .toSorted((left, right) => right.bytes - left.bytes)
        .map(group => (
          <VolumeGroupRow
            key={group.kind}
            group={group}
          />
        ))}
    </SettingsSection>
  )
}
