'use client'

import { ActivityEventsTable } from '@/features/settings/activity/activity-events-table'
import { previewActivityProps } from '@/features/settings/activity/activity-preview-data'
import {
  previewAccounts,
  previewDetail,
  previewHardwareLinks,
  previewList
} from '@/features/virtual-machines/admin/raw-machines-preview'
import { MachinePageClient } from '@/features/virtual-machines/machine/machine-page-client'
import { MachinePageLoading } from '@/features/virtual-machines/machine/machine-page-loading'
import { virtualMachineViews, type VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'
import { pagePath } from '@/shared/navigation/path'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { ConsolePlayerPreview, type PreviewState } from './console-player-preview'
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
          <ConsolePlayerPreview
            state={consoleStateFor(state)}
            icon={previewDetail.machine.icon ?? previewDetail.machine.osIcon ?? 'desktop'}
            embedded
          />
        )
      }
    />
  )
}
