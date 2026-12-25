'use client'

import { useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { ImportDefinitionButton } from '@/features/applications/definition/import-definition-button'
import { useExternalInventory, type ExternalInventory } from '@/features/applications/inventory/use-external-inventory'
import { useInventorySelection } from '@/features/applications/inventory/use-inventory-selection'
import { useManagedInventory, type ManagedInventory } from '@/features/applications/inventory/use-managed-inventory'
import { AppsListProvider } from '@/features/applications/list/components/apps-list-context'
import { AppsSelectionActions } from '@/features/applications/list/components/apps-selection-actions'
import { useContainerWorkspaceInventory } from '@/features/container-workspaces/inventory/use-container-workspace-inventory'
import { MachineList } from '@/features/machines/machine-list'
import { useRemoteDesktopInventory } from '@/features/remote-desktops/inventory/use-remote-desktop-inventory'
import { useVirtualMachineInventory } from '@/features/virtual-machines/inventory/use-virtual-machine-inventory'
import { readFilters } from '@/shared/model/machines/machine-inventory'
import type { ContainerWorkspaceInventory } from '@/features/container-workspaces/inventory/container-workspace-inventory'
import type { RemoteDesktopInventory } from '@/features/remote-desktops/inventory/remote-desktop-inventory'
import type { MachineKindId } from '@/shared/model/machines/machine-kinds'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'

type Props = {
  openedAt: Record<string, number>
  managed: ManagedInventory
  external: ExternalInventory | null
  externalError: boolean
  virtualMachines: VirtualMachineInventory
  containerWorkspaces: ContainerWorkspaceInventory
  remoteDesktops: RemoteDesktopInventory
  /** The kinds of machine the account may add. */
  addable: MachineKindId[]
}

/** Puts the kinds of machine together on the Machines page. This is the one place that names every kind. */
export function MachineInventory({
  managed,
  external,
  externalError,
  virtualMachines,
  containerWorkspaces,
  remoteDesktops,
  addable,
  openedAt
}: Props) {
  const params = useSearchParams()
  const filters = useMemo(() => readFilters(params), [params])
  const userId = managed.currentOwnerUserId

  const offered = addable.filter(kind => kind !== 'external' || external?.availability.enabled)
  const mayAddAndroid = offered.includes('android')
  const devices = useManagedInventory(managed, filters, mayAddAndroid)
  const selection = useInventorySelection(devices.context)
  const machines = useVirtualMachineInventory({
    inventory: virtualMachines,
    filters,
    userId,
    showOwner: managed.canFilterByOwner,
    selection
  })
  const externalKind = useExternalInventory({
    inventory: external,
    failed: externalError,
    filters,
    userId,
    selecting: selection.active,
    mayAdd: offered.includes('external')
  })
  const containers = useContainerWorkspaceInventory({
    inventory: containerWorkspaces,
    filters,
    userId,
    showOwner: managed.canFilterByOwner,
    selecting: selection.active
  })
  const remotes = useRemoteDesktopInventory({
    inventory: remoteDesktops,
    filters,
    userId,
    showOwner: managed.canFilterByOwner,
    selecting: selection.active
  })
  return (
    <AppsListProvider value={devices.context}>
      <MachineList
        kinds={[devices.kind, externalKind, machines.kind, containers, remotes]}
        openedAt={openedAt}
        userId={userId}
        canFilterByOwner={managed.canFilterByOwner}
        addable={offered}
        selection={{
          active: selection.active,
          count: selection.deviceCount + machines.selectedCount,
          start: () => selection.start(),
          end: selection.end,
          disabled: devices.context.isBulkWorking || machines.working
        }}
        selectionActions={<AppsSelectionActions machines={machines.selectionActions} />}
        headerActions={mayAddAndroid && <ImportDefinitionButton />}
        onRetry={async () => {
          if (devices.kind.failed) await devices.refetch()
        }}
        refreshResult={{ version: managed, succeeded: !managed.orchestratorError && !externalError }}
      />
    </AppsListProvider>
  )
}
