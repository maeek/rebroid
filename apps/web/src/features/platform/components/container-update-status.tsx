'use client'

import { createContext, useContext } from 'react'
import { IconCircleArrowUp } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { DataGridEmpty, DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { containerChanges } from '../details/runtime-container-detail/container-detail-utils'
import { ImageUpdateStatus } from './image-update-status'
import { UpdateStateButton } from './update-state-button'
import { imagePullKey, type ImagePullPhase } from './use-runtime-image-pull'
import type { ContainerUpdatePhase } from '../hooks/use-container-updates'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'

/**
 * How far the update of a container is, or else the state of its image. A newer image updates the container, where
 * `onUpdate` can. In every other state the image can be pulled, which leaves the container as it is.
 */
export const ContainerUpdateStatus = ({
  container: { update, updateReference = null, updateCheckedAt = null },
  phase,
  pullPhase,
  name = '',
  busy,
  onUpdate,
  onPull
}: {
  container: Pick<PlatformContainer, 'update' | 'updateReference' | 'updateCheckedAt'>
  phase?: ContainerUpdatePhase
  /** How far a running pull of its image is. */
  pullPhase?: ImagePullPhase
  /** The container, as `onUpdate` names it. */
  name?: string
  busy?: boolean
  /** Asks before it changes anything. */
  onUpdate?: () => void
  onPull?: (reference: string) => void
}) => {
  const t = useTranslations('platform.containers.updates')
  if (phase)
    return (
      <DataGridStatus
        tone='info'
        pulse
      >
        {t('phase', { phase })}
      </DataGridStatus>
    )
  if (!update && !updateReference) return <DataGridEmpty label={t('notChecked')} />
  if (update === 'available' && !pullPhase)
    return onUpdate ? (
      <UpdateStateButton
        tone='warning'
        state={t('available')}
        action={t('updateNamed', { name })}
        icon={IconCircleArrowUp}
        disabled={busy}
        onClick={onUpdate}
      />
    ) : (
      <DataGridStatus tone='warning'>{t('available')}</DataGridStatus>
    )
  return (
    <ImageUpdateStatus
      image={{ update: update ?? null, updateReference, updateCheckedAt }}
      phase={pullPhase}
      onPull={onPull}
    />
  )
}

type ContainerUpdates = {
  /** The running updates, by row. */
  phases: ReadonlyMap<string, ContainerUpdatePhase>
  /** Something in the list is changing, and one change runs at a time. */
  busy: boolean
  /** Opens the confirmation. */
  onUpdate: (container: OnDockerHost<PlatformContainer>) => void
  /** The running pulls, by `imagePullKey`. */
  pullPhases: ReadonlyMap<string, ImagePullPhase>
  onPull: (hostId: string, reference: string) => void
}

/** Keeps the columns while updates run. A list that is loading has none. */
export const ContainerUpdatesContext = createContext<ContainerUpdates | null>(null)

export const ContainerUpdateCell = ({ container }: { container: OnDockerHost<PlatformContainer> }) => {
  const updates = useContext(ContainerUpdatesContext)
  const { hostId, updateReference } = container
  return (
    <ContainerUpdateStatus
      container={container}
      phase={updates?.phases.get(dockerRowId(container))}
      pullPhase={updateReference ? updates?.pullPhases.get(imagePullKey(hostId, updateReference)) : undefined}
      name={container.names[0] ?? container.shortId}
      busy={updates?.busy}
      onUpdate={updates && containerChanges(container).update ? () => updates.onUpdate(container) : undefined}
      onPull={updates ? reference => updates.onPull(hostId, reference) : undefined}
    />
  )
}
