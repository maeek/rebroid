'use client'

import { useTranslations } from 'next-intl'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import {
  DataGridDetailsFact,
  DataGridDetailsFacts,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import type { PlatformInventoryImage, PlatformNetwork, PlatformVolume } from '@/shared/contracts/platform'

const listStyle = 'grid min-w-0 gap-1 font-mono text-xs/5 [overflow-wrap:anywhere]'

/** Every name of an image. The list has room for the first only. */
export const RuntimeImageDetails = ({ image }: { image: PlatformInventoryImage }) => {
  const t = useTranslations('platform.images.details')
  if (image.repoTags.length < 2) return null
  return (
    <DataGridDetailsSection title={t('names')}>
      <ul className={listStyle}>
        {image.repoTags.map(name => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </DataGridDetailsSection>
  )
}

/** What the columns of the list do not say about a network. */
export const RuntimeNetworkDetails = ({ network }: { network: PlatformNetwork }) => {
  const t = useTranslations('platform.networks.details')
  const yesNo = (value: boolean) => (value ? t('yes') : t('no'))
  return (
    <DataGridDetailsSection title={t('title')}>
      <DataGridDetailsFacts>
        <DataGridDetailsFact label={t('internal')}>{yesNo(network.internal)}</DataGridDetailsFact>
        <DataGridDetailsFact label={t('attachable')}>{yesNo(network.attachable)}</DataGridDetailsFact>
        <DataGridDetailsFact label={t('created')}>
          <DataGridTime value={network.createdAt} />
        </DataGridDetailsFact>
      </DataGridDetailsFacts>
    </DataGridDetailsSection>
  )
}

/** What the columns of the list do not say about a volume. */
export const RuntimeVolumeDetails = ({ volume }: { volume: PlatformVolume }) => {
  const t = useTranslations('platform.volumes.details')
  return (
    <DataGridDetailsSection title={t('title')}>
      <DataGridDetailsFacts>
        <DataGridDetailsFact label={t('driver')}>{volume.driver}</DataGridDetailsFact>
        <DataGridDetailsFact label={t('scope')}>{volume.scope}</DataGridDetailsFact>
        {volume.profile ? <DataGridDetailsFact label={t('profile')}>{volume.profile}</DataGridDetailsFact> : null}
      </DataGridDetailsFacts>
    </DataGridDetailsSection>
  )
}
