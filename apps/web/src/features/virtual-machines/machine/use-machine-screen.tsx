'use client'

import { useState, type ReactNode } from 'react'
import { IconDeviceDesktopOff } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { virtualMachineFullPageHref } from '@/shared/model/machines/virtual-machine-links'
import { isVirtualMachineInactive } from '@/shared/model/machines/virtual-machine-power-actions'
import { usePinnedConsole } from '@/shared/ui/console-player/pinned-console-context'
import { ScreenOnceShown } from '@/shared/ui/device-page/screen-once-shown'
import { StateView, type StateViewAction } from '@/shared/ui/state-view'
import { VmDockedConsole } from '../console/vm-docked-console'
import { machineSharedFolder } from './files/use-machine-files'
import type { VirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { MachineConnectionAbilities } from '@/shared/permissions/machine-connections'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { Route } from 'next'

type MissingScreen = { title: string; description?: string; action?: StateViewAction }

/** The console on top of a machine's page: when it opens, and why there is none to show. */
export const useMachineScreen = ({
  detail,
  machine,
  abilities,
  connections,
  runner,
  isAdmin,
  mine,
  startAction,
  hostHref,
  workflowsHref,
  viewer
}: {
  detail: VirtualMachineDetailRead
  /** The live state of the machine in `detail`. */
  machine: VirtualMachineDetailRead['machine']
  abilities: VirtualMachineAbilities
  connections?: MachineConnectionAbilities
  runner: VirtualMachineActionRunner
  isAdmin: boolean
  /** The machine is the account's own. */
  mine: boolean
  startAction?: StateViewAction
  hostHref?: Route
  workflowsHref?: Route
  /** Replaces the console, for previews that cannot reach a host. */
  viewer?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.machine')
  const tAdmin = useTranslations('virtualMachines.admin')
  const tConsole = useTranslations('virtualMachines.console')
  const pinned = usePinnedConsole()?.pinnedId === `vm:${machine.hostId}/${machine.uuid}`
  const [open, setOpen] = useState(false)
  const [remoteDesktopRequest, setRemoteDesktopRequest] = useState(0)
  // Opening a console takes a session and is logged, so looking at someone else's machine does not open one.
  // A machine that is off has nothing to show: its page starts with the heading, and the console opens when it starts.
  // Once open it stays, whatever happens to the machine's owner or to a console restored from the mini-player.
  if (!open && ((mine && !isVirtualMachineInactive(machine.state)) || pinned)) setOpen(true)

  const shown = Boolean(viewer) || (abilities.openConsole && open)
  // Phones say why there is no console in its own pane. On desktop the page starts with its heading, which already
  // names a stopped machine and starts it; the other reasons are a notice under the tabs.
  let missing: MissingScreen | null = null
  if (!shown && !abilities.openConsole) {
    missing = { title: t('noConsole.title'), description: t('noConsole.description') }
  } else if (!shown && isVirtualMachineInactive(machine.state)) {
    missing = { title: tConsole('state.stopped.title'), action: startAction }
  } else if (!shown) {
    missing = {
      title: t('consoleClosed.title'),
      description: t('consoleClosed.description'),
      action: { label: tAdmin('menu.openConsole'), onClick: () => setOpen(true) }
    }
  }

  const screen = missing ? (
    <StateView
      scope='grid'
      kind='not-applicable'
      icon={<IconDeviceDesktopOff />}
      title={missing.title}
      description={missing.description}
      actions={missing.action ? [missing.action] : []}
    />
  ) : (
    (viewer ?? (
      <ScreenOnceShown>
        <VmDockedConsole
          hostId={machine.hostId}
          uuid={machine.uuid}
          initial={detail}
          abilities={abilities}
          fullPageHref={virtualMachineFullPageHref(machine.hostId, machine.uuid)}
          hostHref={hostHref}
          workflowsHref={workflowsHref}
          canStopWorkflow={isAdmin}
          canSetGuestAddress={isAdmin}
          connections={connections}
          sharedFolder={machineSharedFolder(machine.hostId, machine.uuid)}
          remoteDesktopRequest={remoteDesktopRequest}
          runner={runner}
        />
      </ScreenOnceShown>
    ))
  )

  return {
    screen,
    /** There is a console to show. */
    shown,
    /** The console was opened during this visit, also when the account cannot see it. */
    opened: open,
    /** Why there is no console, for the page on desktop. Null where its heading says it already. */
    missingNotice: missing?.description ? <MissingScreenNotice {...missing} /> : null,
    /** Opens the console over Remote Desktop. */
    connectRemoteDesktop: () => {
      setOpen(true)
      setRemoteDesktopRequest(count => count + 1)
    }
  }
}

const MissingScreenNotice = ({ title, description, action }: MissingScreen) => (
  <Notice
    className='max-lg:hidden'
    title={title}
    description={description}
    actions={
      action ? (
        <Button
          size='sm'
          variant='secondary'
          onClick={action.onClick}
        >
          {action.label}
        </Button>
      ) : null
    }
  />
)
