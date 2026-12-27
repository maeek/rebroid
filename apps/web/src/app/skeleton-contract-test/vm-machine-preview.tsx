'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ActivityEventsTable } from '@/features/settings/activity/activity-events-table'
import { previewActivityProps } from '@/features/settings/activity/activity-preview-data'
import {
  previewAccounts,
  previewConnections,
  previewDetail,
  previewHardwareLinks,
  previewList
} from '@/features/virtual-machines/admin/raw-machines-preview'
import { machineConnectionsQuery } from '@/features/virtual-machines/console/use-machine-connections'
import { rdpInfoQuery } from '@/features/virtual-machines/console/use-rdp-info'
import { VmDockedConsole } from '@/features/virtual-machines/console/vm-docked-console'
import { MachinePageClient } from '@/features/virtual-machines/machine/machine-page-client'
import { MachinePageLoading } from '@/features/virtual-machines/machine/machine-page-loading'
import { virtualMachineViews, type VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'
import { pagePath } from '@/shared/navigation/path'
import { machineConnectionAbilities } from '@/shared/permissions/machine-connections'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { ConsolePlayerPreview, installConsolePreviewMint, type PreviewState } from './console-player-preview'
import { installFilesPreview, previewRdpInfo } from './vm-files-preview'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'

const xml = `<domain type='kvm'>
  <name>build-ubuntu</name>
  <uuid>${previewDetail.machine.uuid}</uuid>
  <memory unit='KiB'>8388608</memory>
  <vcpu placement='static'>4</vcpu>
</domain>`

const machineStateFor = (state: string | undefined) => {
  if (state === 'shutoff') return { state: 'shutoff', stateReason: 'shutdown' } as const
  if (state === 'paused') return { state: 'paused', stateReason: 'user' } as const
  return { state: 'running', stateReason: 'booted' } as const
}

const detailFor = (state: string | undefined, host: string | undefined): VirtualMachineDetailRead => {
  return {
    ...previewDetail,
    host: host === 'stale' ? { ...previewList.hosts[1], hostId: previewDetail.machine.hostId } : previewDetail.host,
    machine: {
      ...previewDetail.machine,
      ...machineStateFor(state)
    },
    console: {
      ...previewDetail.console,
      vnc:
        state === 'setup' ? { state: 'setup-required', reason: 'no-vnc', hasPassword: null } : previewDetail.console.vnc
    }
  }
}

const withoutOwner = (detail: VirtualMachineDetailRead): VirtualMachineDetailRead => ({
  ...detail,
  machine: { ...detail.machine, ownerUserId: null }
})

const consoleStateFor = (state: string | undefined): PreviewState => {
  if (state === 'shutoff') return 'stopped'
  return state === 'setup' ? 'setup' : 'connected'
}

/** More connections than the tabs have room for, one with the longest texts. */
const manyConnections = {
  ...previewConnections,
  connections: [
    ...previewConnections.connections,
    {
      ...previewConnections.connections[1],
      id: '3b8e4c47-7d2f-4a1b-9c0e-1f2a3b4c5d33',
      name: 'Accounting workstation of the second floor',
      protocol: 'rdp' as const,
      host: 'workstation-accounting-second-floor.departments.office.example.com',
      port: 33389
    }
  ]
}

const Screen = ({ state, detail }: { state?: string; detail: VirtualMachineDetailRead }) => {
  const { machine } = detail
  const linked = state === 'linked' || state === 'many-linked'
  useState(() => {
    if (linked && typeof window !== 'undefined') installConsolePreviewMint()
  })
  if (linked)
    return (
      <VmDockedConsole
        hostId={machine.hostId}
        uuid={machine.uuid}
        initial={detail}
        abilities={virtualMachineAbilities({}, true)}
        connections={machineConnectionAbilities({}, true)}
        fullPageHref={pagePath('/viewer/vm/[hostId]/[uuid]', machine)}
      />
    )
  return (
    <ConsolePlayerPreview
      state={consoleStateFor(state)}
      icon={machine.icon ?? machine.osIcon ?? 'desktop'}
      embedded
    />
  )
}

/** The machine page against fixture data and an in-browser guest, for browser previews. Its actions need a real host. */
export const VmMachinePreview = ({
  view,
  state,
  abilities,
  host,
  unowned = false,
  loading
}: {
  view?: string
  state?: string
  abilities?: string
  host?: string
  unowned?: boolean
  loading?: boolean
}) => {
  const queries = useQueryClient()
  // The list has no server here to come from.
  useState(() => {
    const { hostId, uuid } = previewDetail.machine
    const connections = state === 'many-linked' ? manyConnections : previewConnections
    queries.setQueryData(machineConnectionsQuery(hostId, uuid).queryKey, connections)
    if (view !== 'files') return
    queries.setQueryData(rdpInfoQuery(hostId, uuid).queryKey, previewRdpInfo)
    // The shell of the previews asks nothing by itself.
    for (const key of ['session-files', 'shared-folder']) queries.setQueryDefaults([key], { enabled: true })
    if (typeof window !== 'undefined') installFilesPreview()
  })
  if (loading) return <MachinePageLoading />
  const minimal = abilities === 'minimal'
  const granted = minimal
    ? virtualMachineAbilities({ 'virtual-machines:view': true }, false)
    : virtualMachineAbilities({}, true)
  const views = virtualMachineViews.filter(item => {
    if (!minimal) return true
    return item === 'overview'
  })
  const requested = virtualMachineViews.find(item => item === view)
  const current: VirtualMachineView = requested && views.includes(requested) ? requested : 'overview'
  return (
    <MachinePageClient
      detail={unowned ? withoutOwner(detailFor(undefined, host)) : detailFor(state, host)}
      abilities={granted}
      connections={minimal ? undefined : machineConnectionAbilities({}, true)}
      views={views}
      view={current}
      isAdmin={!minimal}
      viewerUserId='ada'
      accounts={minimal ? [] : previewAccounts}
      xml={{ xml: { host: previewDetail.host, xml } }}
      links={minimal ? undefined : previewHardwareLinks}
      activity={
        <ActivityEventsTable
          {...previewActivityProps}
          application={{
            id: `${previewDetail.machine.hostId}/${previewDetail.machine.uuid}`,
            name: 'Build server',
            href: pagePath('/machines/vm/[hostId]/[uuid]/activity', previewDetail.machine),
            resourceType: 'virtual_machine'
          }}
        />
      }
      viewer={
        minimal || unowned ? undefined : (
          <Screen
            state={state}
            detail={detailFor(state, host)}
          />
        )
      }
    />
  )
}
