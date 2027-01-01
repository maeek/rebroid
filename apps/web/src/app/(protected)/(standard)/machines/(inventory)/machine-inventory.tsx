'use client'

import { useEffect, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { useDeviceDefinitionImporter } from '@/features/applications/definition/use-device-definition-importer'
import {
  useExternalInventory,
  type ExternalInventoryRead
} from '@/features/applications/inventory/use-external-inventory'
import { useManagedInventory, type ManagedInventory } from '@/features/applications/inventory/use-managed-inventory'
import { AppsListProvider } from '@/features/applications/list/components/apps-list-context'
import { useContainerWorkspaceInventory } from '@/features/container-workspaces/inventory/use-container-workspace-inventory'
import { ImportFileButton } from '@/features/machines/import/import-file-button'
import { MachineList } from '@/features/machines/machine-list'
import { useInventorySelection } from '@/features/machines/selection/use-inventory-selection'
import { useRemoteDesktopInventory } from '@/features/remote-desktops/inventory/use-remote-desktop-inventory'
import { useMachineXmlImporter } from '@/features/virtual-machines/import/use-machine-xml-importer'
import { useVirtualMachineInventory } from '@/features/virtual-machines/inventory/use-virtual-machine-inventory'
import { useStreamed } from '@/hooks/use-streamed'
import { readFilters } from '@/shared/model/machines/machine-inventory'
import { seenMachinesName } from '@/shared/model/machines/seen-machines'
import { useSeen } from '@/shared/model/seen-pages'
import { useShellUser } from '@/shared/model/shell-user-context'
import type { ContainerWorkspaceInventory } from '@/features/container-workspaces/inventory/container-workspace-inventory'
import type { RemoteDesktopInventory } from '@/features/remote-desktops/inventory/remote-desktop-inventory'
import type { MachineKindId } from '@/shared/model/machines/machine-kinds'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'
import type { Streamed } from '@/shared/model/streamed'

export type InventoryAccount = {
  userId: string
  canFilterByOwner: boolean
  /** The kinds of machine the account may add. */
  addable: MachineKindId[]
  /** When it last opened each machine in this console, by machine id. */
  visits: Record<string, number>
}

type Inventories = {
  managed: ManagedInventory
  external: ExternalInventoryRead
  virtualMachines: VirtualMachineInventory
  containerWorkspaces: ContainerWorkspaceInventory
  remoteDesktops: RemoteDesktopInventory
}

/** One read for each kind, so that a slow one holds back only its own machines. */
export type InventorySources = { [Kind in keyof Inventories]: Streamed<Inventories[Kind]> }

/** What the page showed last. A kind that could not be read is left out. */
type SeenMachines = { account: InventoryAccount } & Partial<Inventories>

const available = <Read extends { status: string }>(read: Read | undefined) =>
  read?.status === 'unavailable' ? undefined : read

/** The orchestrator remembers when a container or remote desktop was last open, almost always by its owner. */
const openedTimes = ({ account, containerWorkspaces, remoteDesktops }: Partial<SeenMachines>) => {
  const opened = { ...account?.visits }
  const add = (id: string, ownerUserId: string | null, at: string | null) => {
    if (at && ownerUserId === account?.userId) opened[id] = Date.parse(at)
  }
  if (containerWorkspaces?.status === 'ready')
    for (const { id, ownerUserId, lastViewedAt } of containerWorkspaces.list.workspaces)
      add(id, ownerUserId, lastViewedAt)
  if (remoteDesktops?.status === 'ready')
    for (const { id, ownerUserId, lastOpenedAt } of remoteDesktops.list.remoteDesktops)
      add(id, ownerUserId, lastOpenedAt)
  return opened
}

/**
 * Puts the kinds of machine together on the Machines page. This is the one place that names every kind. Without its
 * sources the page is still loading, and shows the machines that it showed last.
 */
export function MachineInventory({
  account: givenAccount,
  addable,
  sources
}: {
  account?: InventoryAccount
  /** The kinds the account may add, as far as the browser knows before the page has its account. */
  addable?: MachineKindId[]
  sources?: InventorySources
}) {
  const params = useSearchParams()
  const filters = useMemo(() => readFilters(params), [params])
  const { seen, remember } = useSeen<SeenMachines>(seenMachinesName, '')
  const account = givenAccount ?? seen?.account
  const managed = useStreamed(sources?.managed, seen?.managed)
  const external = useStreamed(sources?.external, seen?.external)
  const virtualMachines = useStreamed(sources?.virtualMachines, seen?.virtualMachines)
  const containerWorkspaces = useStreamed(sources?.containerWorkspaces, seen?.containerWorkspaces)
  const remoteDesktops = useStreamed(sources?.remoteDesktops, seen?.remoteDesktops)

  const shown = useMemo(
    () => ({
      managed: managed.data?.orchestratorError ? undefined : managed.data,
      external: external.data?.error ? undefined : external.data,
      virtualMachines: available(virtualMachines.data),
      containerWorkspaces: available(containerWorkspaces.data),
      remoteDesktops: available(remoteDesktops.data)
    }),
    [managed.data, external.data, virtualMachines.data, containerWorkspaces.data, remoteDesktops.data]
  )
  useEffect(() => {
    if (givenAccount) remember({ account: givenAccount, ...shown })
  }, [givenAccount, shown, remember])
  const openedAt = useMemo(() => openedTimes({ account, ...shown }), [account, shown])

  const userId = account?.userId ?? ''
  const showOwner = account?.canFilterByOwner ?? false
  const externalOff = external.data !== undefined && !external.data.external?.availability.enabled
  const offered = (givenAccount?.addable ?? addable ?? account?.addable)?.filter(
    kind => kind !== 'external' || !externalOff
  )
  const mayAddAndroid = offered?.includes('android') ?? false
  const isAdmin = useShellUser()?.isPlatformAdmin
  // A domain XML can reach into its host, so importing one is for administrators.
  const mayImportXml = Boolean(isAdmin && offered?.includes('virtual-machine'))
  const importers = [useMachineXmlImporter(mayImportXml), useDeviceDefinitionImporter(mayAddAndroid)]
  const selection = useInventorySelection()
  const common = { filters, userId, showOwner, selection }
  const devices = useManagedInventory({ inventory: managed.data, filters, mayAdd: mayAddAndroid, selection })
  const externalKind = useExternalInventory({
    inventory: external.data,
    filters,
    userId,
    selecting: selection.active
  })
  const machines = useVirtualMachineInventory({ ...common, inventory: virtualMachines.data, isAdmin })
  const containers = useContainerWorkspaceInventory({ ...common, inventory: containerWorkspaces.data })
  const remotes = useRemoteDesktopInventory({ ...common, inventory: remoteDesktops.data })
  const reads = [managed, external, virtualMachines, containerWorkspaces, remoteDesktops]
  return (
    <AppsListProvider value={devices.context}>
      <MachineList
        kinds={[
          { ...devices.kind, outdated: managed.outdated },
          { ...externalKind, outdated: external.outdated },
          { ...machines, outdated: virtualMachines.outdated },
          { ...containers, outdated: containerWorkspaces.outdated },
          { ...remotes, outdated: remoteDesktops.outdated }
        ]}
        openedAt={openedAt}
        userId={userId}
        canFilterByOwner={showOwner}
        addable={offered}
        selection={selection}
        headerActions={<ImportFileButton importers={importers} />}
        onRetry={async () => {
          if (devices.kind.failed) await devices.refetch()
        }}
        refreshResult={{
          version: managed.data,
          succeeded:
            !managed.data?.orchestratorError &&
            !external.data?.error &&
            [virtualMachines, containerWorkspaces, remoteDesktops].every(read => read.data?.status !== 'unavailable')
        }}
        reading={reads.some(read => !read.current)}
      />
    </AppsListProvider>
  )
}
