'use client'

import { useMemo, useState } from 'react'
import { IconPlayerPlay, IconPlayerStop } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import {
  containerWorkspaceCondition,
  containerWorkspaceListQueryKey,
  containerWorkspacesBffPath,
  containerWorkspaceKeepsFiles,
  containerWorkspaceSwitch
} from '@/shared/model/machines/container-workspace'
import { matchesInventory, type InventoryFilters, type InventoryKind } from '@/shared/model/machines/machine-inventory'
import { InventoryRow } from '@/shared/ui/inventory-row'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { EphemeralBadge } from '../ephemeral-badge'
import { StopWorkspaceDialog } from '../stop-workspace-dialog'
import { useWorkspaceSwitch } from '../use-workspace-switch'
import {
  containerWorkspaceOrigin,
  toContainerWorkspaceListItems,
  type ContainerWorkspaceInventory,
  type ContainerWorkspaceListItem
} from './container-workspace-inventory'
import { containerWorkspaceModel } from './container-workspace-model'
import { ContainerWorkspaceTile, containerWorkspaceTileRatio } from './container-workspace-tile'
import type { ContainerWorkspaces } from '@/shared/contracts/container-workspaces'

const noItems: ContainerWorkspaceListItem[] = []
const switchIcons = { start: IconPlayerPlay, stop: IconPlayerStop } as const

/** Container workspaces, as the machine list shows them. */
export function useContainerWorkspaceInventory({
  inventory,
  filters,
  userId,
  showOwner,
  selecting
}: {
  inventory: ContainerWorkspaceInventory
  filters: InventoryFilters
  userId: string
  showOwner: boolean
  /** Whether machines are being selected, which containers cannot join. */
  selecting: boolean
}): InventoryKind<ContainerWorkspaceListItem> {
  const t = useTranslations('containerWorkspaces')
  const tMachines = useTranslations('machines')
  const failureText = useFailureText()
  const { run, pendingOf } = useWorkspaceSwitch((workspace, action, error) =>
    failureText.toast(
      t(action === 'stop' ? 'actions.stopFailed' : 'actions.startFailed', { name: workspace.name }),
      new ActionResultError(error)
    )
  )
  const shown = inventory.status !== 'hidden'
  const ready = inventory.status === 'ready' ? inventory : null
  const { data } = useQuery({
    queryKey: containerWorkspaceListQueryKey,
    queryFn: ({ signal }) => getBff<ContainerWorkspaces>(containerWorkspacesBffPath, signal),
    initialData: ready?.list,
    enabled: shown,
    ...useLiveQueryOptions(['container-workspaces'], 5_000)
  })
  const list = shown ? data : undefined
  const ownerNames = ready?.ownerNames
  const all = useMemo(
    () => (list ? toContainerWorkspaceListItems(list.workspaces, ownerNames) : noItems),
    [list, ownerNames]
  )
  const rows = useMemo(
    () => all.filter(item => matchesInventory(item, containerWorkspaceModel, filters, userId)),
    [all, filters, userId]
  )

  /** The container whose stop has to be confirmed. */
  const [stoppingId, setStoppingId] = useState<string | null>(null)
  const stopping = all.find(({ id, workspace }) => id === stoppingId && containerWorkspaceSwitch(workspace) === 'stop')

  /** Most containers have the name of what they were made from, which is not worth saying twice. */
  const captionOf = ({ name, workspace, ownerDisplayName }: ContainerWorkspaceListItem) => {
    const origin = containerWorkspaceOrigin(workspace)
    return [origin === name ? null : origin, showOwner ? ownerDisplayName : null].filter(Boolean).join(' · ')
  }
  const stateOf = ({ workspace }: ContainerWorkspaceListItem) => t(`state.${containerWorkspaceCondition(workspace)}`)
  const switchOf = ({ workspace }: ContainerWorkspaceListItem) => {
    const action = shown && inventory.abilities.operate ? containerWorkspaceSwitch(workspace) : null
    // Without its template it cannot start. Its page says so.
    if (!action || (action === 'start' && !workspace.template)) return undefined
    const Icon = switchIcons[action]
    return {
      action,
      label: t(`actions.${action}`),
      icon: <Icon aria-hidden />,
      disabled: pendingOf(workspace.id) !== undefined,
      onClick: () => {
        if (action === 'stop' && !containerWorkspaceKeepsFiles(workspace)) setStoppingId(workspace.id)
        else void run(workspace, action)
      }
    }
  }

  return {
    id: 'container',
    model: containerWorkspaceModel,
    pageParam: 'containerPage',
    shown,
    all,
    rows,
    failed: inventory.status === 'unavailable' && !list,
    selectable: false,
    detail: stateOf,
    ratio: () => containerWorkspaceTileRatio,
    row: item => {
      const change = switchOf(item)
      return (
        <InventoryRow
          key={item.id}
          leading={
            <WorkspaceIconTile
              imageId={item.workspace.image.id}
              compact
            />
          }
          device={item}
          href={containerWorkspaceModel.href(item)}
          badge={
            containerWorkspaceKeepsFiles(item.workspace) ? null : (
              <EphemeralBadge className='px-1.5 py-0 text-3xs leading-4' />
            )
          }
          facts={[tMachines('source.container'), captionOf(item)].filter(Boolean).join(' · ')}
          status={stateOf(item)}
        >
          {change ? (
            <MutationButton
              size='sm'
              variant='secondary'
              pending={change.disabled}
              aria-label={tMachines('tile.quickAction', { action: change.label, name: item.name })}
              onClick={change.onClick}
            >
              {change.icon}
              {change.label}
            </MutationButton>
          ) : null}
        </InventoryRow>
      )
    },
    tile: (item, identifier) => (
      <ContainerWorkspaceTile
        key={item.id}
        item={item}
        caption={captionOf(item) || tMachines('source.container')}
        identifier={identifier}
        quickAction={selecting ? undefined : switchOf(item)}
        showScreen={shown && inventory.abilities.open}
        inactive={selecting}
      />
    ),
    notices: list?.unavailable && (
      <Notice
        tone='warning'
        title={t('engineSilent.title')}
        description={t('engineSilent.description')}
      />
    ),
    dialogs: (
      <StopWorkspaceDialog
        workspace={stopping?.workspace ?? null}
        pending={stopping !== undefined && pendingOf(stopping.id) !== undefined}
        onClose={() => setStoppingId(null)}
        onConfirm={workspace => void run(workspace, 'stop').then(() => setStoppingId(null))}
      />
    )
  }
}
