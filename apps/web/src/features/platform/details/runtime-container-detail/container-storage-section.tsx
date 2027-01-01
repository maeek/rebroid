'use client'

import { useTranslations } from 'next-intl'
import { volumeHref } from '@/features/platform/components/runtime-volumes-section-model'
import { DetailFieldRow } from '@/shared/ui/detail-fields'
import { PlatformDetailPanel, PlatformDetailPanelsLoading } from '@/shared/ui/platform/platform-detail-panel'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { ContainerInspect, ContainerInspectMount } from '@/shared/model/platform/docker-inspect'

const knownTypes = ['volume', 'bind', 'tmpfs'] as const

const MountSource = ({ hostId, mount }: { hostId: string; mount: ContainerInspectMount }) => {
  const t = useTranslations('platformDetails.container.storage')
  if (mount.type === 'tmpfs') return <span className='font-sans'>{t('inMemory')}</span>
  if (!mount.source) return <span className='font-sans'>{t('anonymous')}</span>
  if (mount.type !== 'volume') return mount.source
  return (
    <>
      <ResourceLink
        className='whitespace-normal'
        href={volumeHref({ hostId, name: mount.source })}
      >
        {mount.anonymous ? mount.source.slice(0, 12) : mount.source}
      </ResourceLink>
      {mount.anonymous ? <span className='font-sans text-foreground-muted'>{` · ${t('anonymous')}`}</span> : null}
    </>
  )
}

const Mount = ({ hostId, mount }: { hostId: string; mount: ContainerInspectMount }) => {
  const t = useTranslations('platformDetails.container.storage')
  const type = knownTypes.find(known => known === mount.type)
  // Docker's own driver is what everyone expects.
  const detail = mount.detail === 'local' ? null : mount.detail
  return (
    <li className='@container border-t border-surface-border/45 pt-4 first:border-t-0 first:pt-0'>
      <dl className='grid min-w-0 grid-cols-2 gap-x-5 gap-y-3 [&>:nth-child(-n+2)]:col-span-2 @min-[40rem]:[&>:nth-child(-n+2)]:col-span-1 @min-[40rem]:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]'>
        <DetailFieldRow
          label={t('destination')}
          copyValue={mount.destination}
          code
        >
          {mount.destination}
        </DetailFieldRow>
        <DetailFieldRow
          label={t('source')}
          copyValue={mount.source ?? undefined}
          code
        >
          <MountSource
            hostId={hostId}
            mount={mount}
          />
        </DetailFieldRow>
        <DetailFieldRow label={t('type')}>
          {[type ? t(`types.${type}`) : mount.type, detail].filter(Boolean).join(' · ')}
        </DetailFieldRow>
        <DetailFieldRow label={t('access')}>{mount.writable ? t('readWrite') : t('readOnly')}</DetailFieldRow>
      </dl>
    </li>
  )
}

/** What is mounted in the container: where it stands, where it comes from and whether the container may change it. */
export const ContainerStorageSection = ({ hostId, inspect }: { hostId: string; inspect: ContainerInspect }) => {
  const t = useTranslations('platformDetails.container.storage')
  return (
    <PlatformDetailPanel
      title={t('title')}
      summary={t('mountCount', { count: inspect.mounts.length })}
    >
      {inspect.mounts.length ? (
        <ul className='grid gap-4'>
          {inspect.mounts.map(mount => (
            <Mount
              key={mount.destination}
              hostId={hostId}
              mount={mount}
            />
          ))}
        </ul>
      ) : (
        <p className='text-sm text-foreground-muted'>{t('empty')}</p>
      )}
    </PlatformDetailPanel>
  )
}

export const ContainerStorageLoading = () => {
  const t = useTranslations('platformDetails.container.storage')
  return <PlatformDetailPanelsLoading titles={[t('title')]} />
}
