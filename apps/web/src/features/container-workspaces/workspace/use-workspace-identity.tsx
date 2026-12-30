'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import {
  containerWorkspaceKeepsFiles,
  containerWorkspaceTone,
  type ContainerWorkspaceCondition
} from '@/shared/model/machines/container-workspace'
import { headingTileClassName, type MachinePageIdentity } from '@/shared/ui/device-page/machine-page-layout'
import { MachineRunMark } from '@/shared/ui/machine-state/machine-run-mark'
import { MachineStateBadge } from '@/shared/ui/machine-state/machine-state-badge'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { EphemeralBadge } from '../ephemeral-badge'
import type { ContainerActionTarget } from '@/shared/contracts/container-workspaces'

/** The heading of a container's page: its icon, name, state and what it runs. */
export const useWorkspaceIdentity = () => {
  const t = useTranslations('containerWorkspaces.state')
  return (
    workspace: ContainerActionTarget,
    condition: ContainerWorkspaceCondition,
    refresh: ReactNode
  ): MachinePageIdentity => {
    const { id, name, image, color } = workspace
    const badge = { tone: containerWorkspaceTone(condition), label: t(condition) }
    return {
      key: id,
      name,
      icon: 'docker',
      color: color ?? null,
      tile: {
        heading: (
          <WorkspaceIconTile
            imageId={image.id}
            name={name}
            color={color}
            className={headingTileClassName}
            glyphClassName='size-7'
          />
        ),
        compact: (
          <WorkspaceIconTile
            imageId={image.id}
            name={name}
            color={color}
            compact
          />
        )
      },
      badge: (
        <>
          <MachineStateBadge {...badge} />
          <MachineRunMark
            machine={{ kind: 'container-workspace', id }}
            linked
          />
          {containerWorkspaceKeepsFiles(workspace) ? null : <EphemeralBadge />}
        </>
      ),
      textBadge: (
        <span className='flex min-w-0 items-center gap-1.5'>
          <MachineStateBadge
            {...badge}
            variant='text'
            className='text-2xs/3'
          />
          <MachineRunMark
            machine={{ kind: 'container-workspace', id }}
            className='text-2xs/3'
          />
        </span>
      ),
      detail: image.name,
      refresh
    }
  }
}
