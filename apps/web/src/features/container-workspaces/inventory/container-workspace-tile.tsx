'use client'

import type { ComponentProps } from 'react'
import { useTranslations } from 'next-intl'
import {
  containerWorkspaceCondition,
  containerWorkspaceFrameState,
  containerWorkspaceHref,
  containerWorkspaceKeepsFiles,
  containerWorkspaceTone
} from '@/shared/model/machines/container-workspace'
import { MachineScreen } from '@/shared/ui/app-icon/machine-screen'
import { containerWorkspaceScreen } from '@/shared/ui/app-icon/machine-screen-sources'
import { DesktopFrame } from '@/shared/ui/desktop-frame/desktop-frame'
import { DeviceStage } from '@/shared/ui/device-frame/device-frame'
import { machineColors } from '@/shared/ui/machine-icon/machine-color'
import { MachineTile } from '@/shared/ui/machine-tile/machine-tile'
import { WorkspaceGlyph } from '@/shared/ui/workspace-icon/workspace-icon'
import { EphemeralBadge } from '../ephemeral-badge'
import type { ContainerWorkspaceListItem } from './container-workspace-inventory'

/** A container workspace in the gallery: a monitor, its name, what it was made from and its actions. */
export function ContainerWorkspaceTile({
  item,
  showScreen,
  ...tile
}: {
  item: ContainerWorkspaceListItem
  /** Whether the account may see the screen, which then covers the icon while the container runs. */
  showScreen: boolean
} & Pick<
  ComponentProps<typeof MachineTile>,
  'caption' | 'identifier' | 'groups' | 'quickAction' | 'selection' | 'onSelect'
>) {
  const t = useTranslations('containerWorkspaces')
  const { name, workspace } = item
  const condition = containerWorkspaceCondition(workspace)
  const status = t(`state.${condition}`)
  return (
    <MachineTile
      {...tile}
      id={item.id}
      name={name}
      href={containerWorkspaceHref(item.id)}
      status={status}
      machine={{ kind: 'container-workspace', id: item.id }}
      badge={
        containerWorkspaceKeepsFiles(workspace) ? null : <EphemeralBadge className='px-1.5 py-0 text-3xs leading-4' />
      }
      monitor={
        <DeviceStage>
          <DesktopFrame
            state={containerWorkspaceFrameState(condition)}
            status={{ label: status, tone: containerWorkspaceTone(condition) }}
            tint={machineColors(workspace)?.background}
            media={
              showScreen && workspace.state === 'running' ? (
                <MachineScreen {...containerWorkspaceScreen(item)} />
              ) : undefined
            }
          >
            <WorkspaceGlyph
              imageId={workspace.image.id}
              className='size-7'
              stroke={1.5}
            />
          </DesktopFrame>
        </DeviceStage>
      }
    />
  )
}
