'use client'

import { createContext, useContext } from 'react'
import { IconCircleArrowUp } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { DataGridEmpty, DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { containerChanges } from '../details/runtime-container-detail/container-detail-utils'
import { UpdateStateButton } from './update-state-button'
import type { ContainerUpdatePhase } from '../hooks/use-container-updates'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'

/** How far the update of a container is, or else whether there is one. With `onUpdate` an update can be started. */
export const ContainerUpdateStatus = ({
  update,
  phase,
  name = '',
  busy,
  onUpdate
}: {
  update: PlatformContainer['update']
  phase?: ContainerUpdatePhase
  /** The container, as `onUpdate` names it. */
  name?: string
  busy?: boolean
  /** Asks before it changes anything. */
  onUpdate?: () => void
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
  if (!update) return <DataGridEmpty label={t('notChecked')} />
  if (update === 'available' && onUpdate)
    return (
      <UpdateStateButton
        tone='warning'
        state={t('available')}
        action={t('updateNamed', { name })}
        icon={IconCircleArrowUp}
        disabled={busy}
        onClick={onUpdate}
      />
    )
  return (
    <DataGridStatus tone={update === 'available' ? 'warning' : 'neutral'}>
      {t(update === 'available' ? 'available' : 'current')}
    </DataGridStatus>
  )
}

type ContainerUpdates = {
  /** The running updates, by row. */
  phases: ReadonlyMap<string, ContainerUpdatePhase>
  /** Something in the list is changing, and one change runs at a time. */
  busy: boolean
  /** Opens the confirmation. */
  onUpdate: (container: OnDockerHost<PlatformContainer>) => void
}

/** Keeps the columns while updates run. A list that is loading has none. */
export const ContainerUpdatesContext = createContext<ContainerUpdates | null>(null)

export const ContainerUpdateCell = ({ container }: { container: OnDockerHost<PlatformContainer> }) => {
  const updates = useContext(ContainerUpdatesContext)
  return (
    <ContainerUpdateStatus
      update={container.update}
      phase={updates?.phases.get(dockerRowId(container))}
      name={container.names[0] ?? container.shortId}
      busy={updates?.busy}
      onUpdate={updates && containerChanges(container).update ? () => updates.onUpdate(container) : undefined}
    />
  )
}
