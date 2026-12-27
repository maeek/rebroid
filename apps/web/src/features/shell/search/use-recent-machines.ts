'use client'

import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import {
  containerWorkspaceSearchArtwork,
  externalDeviceSearchArtwork,
  managedDeviceSearchArtwork,
  virtualMachineSearchArtwork
} from '@/shared/contracts/workspace-search'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { useRecentAppStatusLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { useVirtualMachineStateText } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { useAreaName } from './use-area-name'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { LocalSearchItem } from '@/shared/ui/workspace-search/search-context'

/** The machines the account opened last, newest first. They are read once each time the search opens. */
export function useRecentMachines(enabled: boolean) {
  const areaName = useAreaName()
  const deviceStatus = useRecentAppStatusLabel()
  const machineStatus = useVirtualMachineStateText()
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['workspace-search', 'recent-machines'],
    queryFn: ({ signal }) => getBff<RecentApp[]>('/api/bff/devices/recent', signal),
    enabled,
    staleTime: Infinity,
    refetchOnMount: 'always',
    retry: false,
    refetchOnWindowFocus: false
  })
  const toItem = (machine: RecentApp): LocalSearchItem => {
    const { id, name, vm, workspace, remote, external, icon } = machine
    const href = machine.href ?? appResourceHref(id)
    const item = { key: href, href, title: name }
    if (vm)
      return {
        ...item,
        artwork: virtualMachineSearchArtwork(vm.icon, vm.color),
        detail: [
          areaName('Virtual machines'),
          machineStatus(virtualMachineState(vm, { stale: vm.stale })).text,
          vm.hostName
        ].join(' · ')
      }
    if (workspace)
      return {
        ...item,
        artwork: containerWorkspaceSearchArtwork(workspace.imageId, workspace.color),
        detail: [areaName('Container workspaces'), deviceStatus(machine)].filter(Boolean).join(' · ')
      }
    if (remote)
      return {
        ...item,
        artwork: virtualMachineSearchArtwork(null, remote.color),
        detail: [areaName('Remote desktops'), remote.protocol.toUpperCase(), remote.address].join(' · ')
      }
    return {
      ...item,
      artwork: external ? externalDeviceSearchArtwork : managedDeviceSearchArtwork(icon),
      detail: [areaName('Devices'), deviceStatus(machine)].filter(Boolean).join(' · ')
    }
  }
  return {
    items: data?.map(toItem) ?? [],
    pending: isLoading,
    failed: isError,
    retry: () => void refetch()
  }
}
