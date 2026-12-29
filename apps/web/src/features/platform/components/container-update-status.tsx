'use client'

import { useTranslations } from 'next-intl'
import { DataGridEmpty, DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import type { ContainerUpdatePhase } from '../hooks/use-container-updates'
import type { PlatformContainer } from '@/shared/contracts/platform'

/** How far the update of a container is, or else whether there is one. */
export const ContainerUpdateStatus = ({
  update,
  phase
}: {
  update: PlatformContainer['update']
  phase?: ContainerUpdatePhase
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
  if (!update) return <DataGridEmpty />
  return (
    <DataGridStatus tone={update === 'available' ? 'warning' : 'neutral'}>
      {t(update === 'available' ? 'available' : 'current')}
    </DataGridStatus>
  )
}
