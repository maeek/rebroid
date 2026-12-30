'use client'

import { useState } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useHydrated } from '@/hooks/use-hydrated'
import { pollingQueryKey } from '@/hooks/use-polling-query'
import { recentAppsQueryName } from '@/shared/model/recent-apps/recent-apps'
import { findSeen } from '@/shared/model/seen-pages'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import {
  containerWorkspaceCondition,
  containerWorkspaceListQueryKey,
  type ContainerWorkspaceCondition
} from './container-workspace'
import { seenMachinesName } from './seen-machines'
import type { AndroidApplicationLifecycleStage, AndroidApplicationStatus } from '@/shared/contracts/application'
import type {
  ContainerActionTarget,
  ContainerWorkspace,
  ContainerWorkspaces
} from '@/shared/contracts/container-workspaces'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'
import type { VirtualMachineActionTarget, VirtualMachineList } from '@/shared/contracts/virtual-machines'

/*
 * What the lists that this browser already has say about a machine whose page still loads: its name, its icon and what
 * it was doing. The answer stays while the page loads, and nobody changes the machine by it.
 */

export type KnownAndroidDevice = {
  id: string
  name: string
  icon: string | null
  status: AndroidApplicationStatus
  lifecycleStage: AndroidApplicationLifecycleStage
  displaySize?: { width: number; height: number } | null
}

/** What the Machines page keeps of these kinds. A kind that it could not read has no list. */
type SeenMachineLists = {
  managed?: { apps: readonly KnownAndroidDevice[] }
  external?: { external: { devices: readonly ExternalDevice[] } | null }
  virtualMachines?: { list?: VirtualMachineList }
  containerWorkspaces?: { list?: ContainerWorkspaces }
  remoteDesktops?: { list?: { remoteDesktops: readonly RemoteDesktop[] } }
}

/** Asks once for each machine, and not while the page takes over the HTML of the server, which has no lists. */
const useFound = <Found>(find: (client: QueryClient) => Found | undefined, id: string) => {
  const client = useQueryClient()
  const hydrated = useHydrated()
  const [found, setFound] = useState<{ id: string; value: Found | undefined }>()
  if (hydrated && found?.id !== id) setFound({ id, value: find(client) })
  return found?.id === id ? found.value : undefined
}

const recentMachines = (client: QueryClient) =>
  client.getQueryData<RecentApp[]>(pollingQueryKey(recentAppsQueryName)) ?? []

const inList = ({ machines, hosts }: VirtualMachineList, hostId?: string, uuid?: string) => {
  const machine = machines.find(candidate => candidate.hostId === hostId && candidate.uuid === uuid)
  return machine && { machine, host: hosts.find(candidate => candidate.hostId === hostId) }
}

/** The live stream keeps the first of the lists current. */
export const useKnownVirtualMachine = (hostId: string | undefined, uuid: string | undefined) =>
  useFound<VirtualMachineActionTarget>(client => {
    const list = client.getQueryData<VirtualMachineList>(virtualMachineListQueryKey)
    const listed = list && inList(list, hostId, uuid)
    if (listed) return listed
    const recent = recentMachines(client).find(({ vm }) => vm?.hostId === hostId && vm?.uuid === uuid)?.machine
    if (recent?.kind === 'vm') return recent.target
    return findSeen<SeenMachineLists, VirtualMachineActionTarget>(
      client,
      seenMachinesName,
      ({ virtualMachines }) => virtualMachines?.list && inList(virtualMachines.list, hostId, uuid)
    )
  }, `${hostId}/${uuid}`)

export type KnownContainer = {
  target: ContainerActionTarget
  condition: ContainerWorkspaceCondition
  /** Everything about it, unless only the sidebar knows it. */
  workspace?: ContainerWorkspace
}

export const useKnownContainer = (id: string | undefined) =>
  useFound<KnownContainer>(client => {
    const workspace =
      client
        .getQueryData<ContainerWorkspaces>(containerWorkspaceListQueryKey)
        ?.workspaces.find(candidate => candidate.id === id) ??
      findSeen<SeenMachineLists, ContainerWorkspace>(client, seenMachinesName, ({ containerWorkspaces }) =>
        containerWorkspaces?.list?.workspaces.find(candidate => candidate.id === id)
      )
    if (workspace) return { target: workspace, condition: containerWorkspaceCondition(workspace), workspace }
    for (const { machine, workspace: shown } of recentMachines(client))
      if (shown && machine?.kind === 'container' && machine.target.id === id)
        return { target: machine.target, condition: shown.condition }
    return undefined
  }, `${id}`)

export const useKnownRemoteDesktop = (id: string | undefined) =>
  useFound<RemoteDesktop>(client => {
    for (const { machine } of recentMachines(client))
      if (machine?.kind === 'remote' && machine.target.id === id) return machine.target
    return findSeen<SeenMachineLists, RemoteDesktop>(client, seenMachinesName, ({ remoteDesktops }) =>
      remoteDesktops?.list?.remoteDesktops.find(candidate => candidate.id === id)
    )
  }, `${id}`)

export const useKnownAndroidDevice = (id: string | undefined) =>
  useFound<KnownAndroidDevice>(client => {
    const recent = recentMachines(client).find(entry => entry.id === id && entry.status)
    if (recent?.status)
      return {
        id: recent.id,
        name: recent.name,
        icon: recent.icon ?? null,
        status: recent.status,
        // Where the stage says more than the status, the key of the state is the stage.
        lifecycleStage: (recent.statusKey ?? recent.status) as AndroidApplicationLifecycleStage,
        displaySize: recent.displaySize
      }
    return findSeen<SeenMachineLists, KnownAndroidDevice>(client, seenMachinesName, ({ managed }) =>
      managed?.apps.find(candidate => candidate.id === id)
    )
  }, `${id}`)

export type KnownExternalDevice = {
  name: string
  state: ExternalDevice['connection']['state']
  /** Everything about it, unless only the sidebar knows it. */
  device?: ExternalDevice
}

export const useKnownExternalDevice = (id: string | undefined) =>
  useFound<KnownExternalDevice>(client => {
    const device = findSeen<SeenMachineLists, ExternalDevice>(client, seenMachinesName, ({ external }) =>
      external?.external?.devices.find(candidate => candidate.id === id)
    )
    if (device) return { name: device.name, state: device.connection.state, device }
    const recent = recentMachines(client).find(entry => entry.id === id && entry.external)
    return recent?.external && { name: recent.name, state: recent.external.state }
  }, `${id}`)
