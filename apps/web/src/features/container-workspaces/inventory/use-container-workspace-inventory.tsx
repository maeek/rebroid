'use client'

import { useMemo, useState } from 'react'
import { localHostId } from '@rebroid/core/contracts/host-values'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import {
  deleteContainerWorkspacesAction,
  startContainerWorkspacesAction,
  stopContainerWorkspacesAction
} from '@/server/orchestrator/container-workspaces/actions'
import { useContainerActions } from '@/shared/machine-actions/container/use-container-actions'
import { useWorkspaceAnswer } from '@/shared/machine-actions/container/use-workspace-switch'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import {
  containerWorkspaceCondition,
  containerWorkspaceListQueryKey,
  containerWorkspacesBffPath,
  containerWorkspaceKeepsFiles,
  containerWorkspaceSwitch
} from '@/shared/model/machines/container-workspace'
import {
  machineSelectionPart,
  machineSelectionState,
  matchesInventory,
  type BulkMachineAction,
  type InventoryFilters,
  type InventoryKind,
  type InventorySelection
} from '@/shared/model/machines/machine-inventory'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { InventoryRow } from '@/shared/ui/inventory-row'
import { machineTileRatio } from '@/shared/ui/machine-tile/machine-tile'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { EphemeralBadge } from '../ephemeral-badge'
import {
  containerWorkspaceOrigin,
  toContainerWorkspaceListItems,
  type ContainerWorkspaceInventory,
  type ContainerWorkspaceListItem
} from './container-workspace-inventory'
import { containerWorkspaceModel } from './container-workspace-model'
import { ContainerWorkspaceTile } from './container-workspace-tile'
import type { ContainerWorkspaces } from '@/shared/contracts/container-workspaces'

const noItems: ContainerWorkspaceListItem[] = []
const bulkRequests = {
  start: (items: ContainerWorkspaceListItem[]) => startContainerWorkspacesAction(items.map(({ id }) => id)),
  stop: (items: ContainerWorkspaceListItem[]) => stopContainerWorkspacesAction(items.map(({ id }) => id)),
  // Saved files outlive a delete of several. Each container's own page can delete them too.
  delete: (items: ContainerWorkspaceListItem[]) =>
    deleteContainerWorkspacesAction(
      items.map(({ id, workspace }) => ({ id, removal: { deleteHome: !workspace.keepsHome } }))
    )
} as const

/** Container workspaces, as the machine list shows them. */
export function useContainerWorkspaceInventory({
  inventory,
  filters,
  userId,
  showOwner,
  selection
}: {
  /** Undefined until it is read. */
  inventory: ContainerWorkspaceInventory | undefined
  filters: InventoryFilters
  userId: string
  showOwner: boolean
  selection: InventorySelection
}): InventoryKind<ContainerWorkspaceListItem> {
  const t = useTranslations('containerWorkspaces')
  const tMachines = useTranslations('machines')
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const updatePages = useWorkspaceAnswer()
  const actions = useContainerActions()
  const [working, setWorking] = useState(false)
  const abilities = inventory && inventory.status !== 'hidden' ? inventory.abilities : null
  const shown = abilities !== null
  const ready = inventory?.status === 'ready' ? inventory : null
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
  /** Which server says nothing while all of them run on Rebroid's own. */
  const onOtherServers = all.some(({ workspace }) => workspace.server.id !== localHostId)
  const rows = useMemo(
    () => all.filter(item => matchesInventory(item, containerWorkspaceModel, filters, userId)),
    [all, filters, userId]
  )

  const selected = rows.filter(({ id }) => selection.ids.has(id))
  const bulkAction = (
    action: keyof typeof bulkRequests,
    targets: ContainerWorkspaceListItem[],
    consequence?: string
  ): BulkMachineAction => ({
    targets,
    machines: targets.map(({ id }) => ({ kind: 'container-workspace', id })),
    consequence,
    run: async () => {
      setWorking(true)
      try {
        const { values, succeededIds } = await runBulkAction(failureText, targets, bulkRequests[action], {
          successTitle: t(`bulk.done.${action}`),
          failureTitle: t(`bulk.failed.${action}`)
        })
        for (const workspace of values.values()) updatePages(workspace)
        void queryClient.invalidateQueries({ queryKey: containerWorkspaceListQueryKey })
        return new Set(succeededIds)
      } finally {
        setWorking(false)
      }
    }
  })
  const bulkActions = () => {
    const switchable = (change: 'start' | 'stop') =>
      selected.filter(({ workspace }) => containerWorkspaceSwitch(workspace) === change)
    const losing = (items: ContainerWorkspaceListItem[]) =>
      items.filter(({ workspace }) => !containerWorkspaceKeepsFiles(workspace)).length
    const stopping = switchable('stop')
    const deleting = selected.filter(({ workspace }) => workspace.state !== 'removing')
    const lostByStop = losing(stopping)
    const lostByDelete = losing(deleting)
    return {
      // Without its template it cannot start. Its page says so.
      start: bulkAction(
        'start',
        switchable('start').filter(({ workspace }) => workspace.template)
      ),
      stop: bulkAction(
        'stop',
        stopping,
        lostByStop > 0 ? t('bulk.stopLoses', { count: lostByStop }) : t('bulk.stopKeeps')
      ),
      delete: bulkAction(
        'delete',
        deleting,
        lostByDelete > 0 ? t('bulk.deleteLoses', { count: lostByDelete }) : t('bulk.delete')
      )
    }
  }
  const part = machineSelectionPart({ working, actions: abilities?.operate ? bulkActions() : {} })

  /** Most containers have the name of what they were made from, which is not worth saying twice. */
  const captionOf = ({ name, workspace, ownerDisplayName }: ContainerWorkspaceListItem) => {
    const origin = containerWorkspaceOrigin(workspace)
    return [
      tMachines('source.container'),
      origin === name ? null : origin,
      onOtherServers ? workspace.server.name : null,
      showOwner ? ownerDisplayName : null
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const stateOf = ({ workspace }: ContainerWorkspaceListItem) => t(`state.${containerWorkspaceCondition(workspace)}`)
  const cardProps = (item: ContainerWorkspaceListItem) => ({
    groups: abilities ? actions.groupsFor(item.workspace, abilities) : [],
    quickAction: abilities && actions.primaryFor(item.workspace, abilities),
    selection: machineSelectionState(selection, part, item.id)
  })

  return {
    id: 'container',
    model: containerWorkspaceModel,
    pageParam: 'containerPage',
    shown,
    pending: !inventory || (ready !== null && !list),
    all,
    rows,
    failed: inventory?.status === 'unavailable' && !list,
    selection: part,
    detail: stateOf,
    ratio: () => machineTileRatio,
    row: item => (
      <InventoryRow
        key={item.id}
        leading={
          <WorkspaceIconTile
            imageId={item.workspace.image.id}
            name={item.name}
            color={item.workspace.color}
            className='size-9'
            glyphClassName='size-6'
          />
        }
        device={item}
        href={containerWorkspaceModel.href(item)}
        badge={
          containerWorkspaceKeepsFiles(item.workspace) ? null : (
            <EphemeralBadge className='px-1.5 py-0 text-3xs leading-4' />
          )
        }
        facts={captionOf(item)}
        status={stateOf(item)}
        machine={{ kind: 'container-workspace', id: item.id }}
        selectionDisabled={working}
        {...cardProps(item)}
      />
    ),
    tile: (item, identifier) => (
      <ContainerWorkspaceTile
        key={item.id}
        item={item}
        caption={captionOf(item)}
        identifier={identifier}
        showScreen={!!abilities?.open}
        onSelect={part && (() => selection.start([item.id]))}
        {...cardProps(item)}
      />
    ),
    notices: list?.unavailable && (
      <Notice
        tone='warning'
        title={t('engineSilent.title')}
        description={t('engineSilent.description')}
      />
    ),
    dialogs: actions.dialogs
  }
}
