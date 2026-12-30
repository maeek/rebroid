'use client'

import { useParams } from 'next/navigation'
import { useMayRunWorkflows } from '@/hooks/use-may-run-workflows'
import { useRouteSection } from '@/hooks/use-route-section'
import { useStartAtTop } from '@/hooks/use-start-at-top'
import { useVirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import { useVirtualMachineActions } from '@/shared/machine-actions/virtual-machine/use-virtual-machine-actions'
import { useKnownVirtualMachine } from '@/shared/model/machines/known-machines'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineViews } from '@/shared/model/machines/virtual-machine-links'
import { isVirtualMachineInactive } from '@/shared/model/machines/virtual-machine-power-actions'
import { useShellUser } from '@/shared/model/shell-user-context'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { LoadingPageRefresh } from '@/shared/ui/actions/loading-page-refresh'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { MachineHeaderActions } from '@/shared/ui/machine-actions/machine-action-menus'
import { MachineActionsWait } from '@/shared/ui/machine-actions/machine-actions-wait'
import { machineIdentity, MachineLayout } from './machine-layout'
import { MachinePerformanceSection } from './machine-performance-section'
import { MachineViewSkeleton, TechnicalDetailsLoading } from './machine-section-loading'
import { MachineOverviewSection } from './machine-sections'
import { isOwnMachine, machineViewsFor } from './machine-views'

const wait = () => undefined

/**
 * The machine's page before the server has read it: its tabs, and its name, state and facts where a list of this
 * browser has them. A machine that is off has no screen. One that no list has is taken for off, so its page starts
 * with the heading.
 */
export const MachinePageLoading = () => {
  useStartAtTop()
  const view = useRouteSection(virtualMachineViews)
  const { hostId, uuid } = useParams<{ hostId?: string; uuid?: string }>()
  const user = useShellUser()
  const isAdmin = user?.isPlatformAdmin ?? false
  const abilities = virtualMachineAbilities(user?.permissions ?? {}, isAdmin)
  const views = machineViewsFor(abilities, isAdmin, useMayRunWorkflows())
  const known = useKnownVirtualMachine(hostId, uuid)
  const runner = useVirtualMachineActionRunner()
  const actions = useVirtualMachineActions({ runner, isAdmin })
  const machine = known?.machine
  const host = known?.host
  return (
    <MachineLayout
      loading
      identity={machine && { ...machineIdentity(machine, host), refresh: <LoadingPageRefresh /> }}
      views={views}
      view={view}
      screen={hostId && uuid ? { hostId, uuid } : undefined}
      viewer={<ConsolePlayerSkeleton />}
      viewerOnDesktop={
        machine !== undefined &&
        abilities.openConsole &&
        !isVirtualMachineInactive(machine.state) &&
        isOwnMachine(machine, { isAdmin, userId: user?.id })
      }
      actions={
        known && (
          <MachineActionsWait waiting>
            <MachineHeaderActions
              name={virtualMachineName(known.machine)}
              primary={actions.primaryFor(known, abilities, { page: true })}
              groups={actions.groupsFor(known, abilities, { page: true })}
            />
          </MachineActionsWait>
        )
      }
    >
      {machine && host && view === 'overview' ? (
        <>
          <MachineOverviewSection
            outdated
            runner={runner}
            machine={machine}
            host={host}
            abilities={abilities}
            ownerLabel={isAdmin ? null : undefined}
            onEdit={wait}
            onChangeOwner={isAdmin ? wait : undefined}
            onRelease={isAdmin ? wait : undefined}
          />
          <MachinePerformanceSection
            hostId={machine.hostId}
            uuid={machine.uuid}
            state={machine.state}
          />
          {isAdmin ? <TechnicalDetailsLoading /> : null}
        </>
      ) : (
        <MachineViewSkeleton
          view={view}
          administration={isAdmin}
        />
      )}
    </MachineLayout>
  )
}
