'use client'

import { createContext, useContext } from 'react'
import { IconDownload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { UpdateStateButton, UpdateStateText } from './update-state-button'
import { imagePullKey, type ImagePullPhase } from './use-runtime-image-pull'
import type { OnDockerHost, PlatformInventoryImage } from '@/shared/contracts/platform'

const stateKeys = { available: 'available', current: 'current', failed: 'failed', unchecked: 'notChecked' } as const

/**
 * Whether the registry has a newer image under the name, as a button that pulls it again. An image that no registry
 * knows has nothing to pull, so its state is plain text.
 */
export const ImageUpdateStatus = ({
  image: { update, updateReference, updateCheckedAt },
  phase,
  onPull
}: {
  image: Pick<PlatformInventoryImage, 'update' | 'updateReference' | 'updateCheckedAt'>
  /** How far a running pull of the image is. */
  phase?: ImagePullPhase
  onPull?: (reference: string) => void
}) => {
  const t = useTranslations('platform.images.updates')
  const formatters = useFormatters()
  if (phase)
    return (
      <UpdateStateText
        state='running'
        label={t('phase', { phase })}
      />
    )
  if (update === 'local')
    return (
      <UpdateStateText
        state='local'
        label={t('local')}
        hint={t('localHint')}
      />
    )
  if (!updateReference) return <DataGridEmpty label={t('noName')} />
  const state = update ?? 'unchecked'
  const checked = updateCheckedAt && t('checkedAt', { time: formatters.dateTime(updateCheckedAt) })
  return (
    <UpdateStateButton
      state={state}
      label={t(stateKeys[state])}
      action={t('pullNamed', { name: updateReference })}
      hint={[update === 'failed' ? t('failedHint') : null, checked].filter(Boolean).join(' ')}
      icon={IconDownload}
      disabled={!onPull}
      onClick={() => onPull?.(updateReference)}
    />
  )
}

type ImagePulls = {
  /** The running pulls, by `imagePullKey`. */
  phases: ReadonlyMap<string, ImagePullPhase>
  onPull: (image: OnDockerHost<PlatformInventoryImage>, reference: string) => void
}

/** Keeps the columns while pulls run. A list that is loading has none. */
export const ImagePullsContext = createContext<ImagePulls | null>(null)

export const ImageUpdateCell = ({ image }: { image: OnDockerHost<PlatformInventoryImage> }) => {
  const pulls = useContext(ImagePullsContext)
  const phase = image.repoTags
    .map(tag => pulls?.phases.get(imagePullKey(image.hostId, tag)))
    .find(one => one !== undefined)
  return (
    <ImageUpdateStatus
      image={image}
      phase={phase}
      onPull={pulls ? reference => pulls.onPull(image, reference) : undefined}
    />
  )
}
