'use client'

import { useState, type ReactNode } from 'react'
import { IconAppWindow, IconHistoryOff, IconPlugConnected } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { useVirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import {
  requestApplicationDeletionAction,
  requestApplicationStartAction,
  requestApplicationStopAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { dismissRecentAppAction } from '@/server/recent-apps/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { isAppStartable } from '@/shared/model/applications/app-gallery-status'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import { useShellUser } from '@/shared/model/shell-user-context'
import {
  machineActionGroups,
  withMachineActions,
  type MachineActionGroup
} from '@/shared/ui/machine-actions/machine-action'
import { DeviceActionDialog, type AskedDeviceAction } from '../android/device-action-dialog'
import { useDeviceActionGroups } from '../android/use-device-action-groups'
import { useContainerActions } from '../container/use-container-actions'
import { useRemoteDesktopActions } from '../remote-desktop/use-remote-desktop-actions'
import { useVirtualMachineActions } from '../virtual-machine/use-virtual-machine-actions'
import type { RecentApp } from '@/shared/contracts/recent-app'

type DeviceRequest = 'start' | 'stop' | 'delete'

const deviceRequests = {
  start: requestApplicationStartAction,
  stop: requestApplicationStopAction,
  delete: requestApplicationDeletionAction
} satisfies Record<DeviceRequest, (id: string) => Promise<unknown>>

export type RecentMachineActions = {
  groupsFor: (app: RecentApp) => MachineActionGroup[]
  /** Starts an Android device. Undefined where it runs already or the account may not start it. */
  startOf: (app: RecentApp) => (() => void) | undefined
  isStarting: (id: string) => boolean
  /** Render it once, outside the list: an entry can leave the list while its question is open. */
  dialogs: ReactNode
}

/**
 * The menus of a list that holds recent machines of every kind, such as the sidebar's. Each offers what the machine's
 * own page offers this account, and takes the machine out of the list.
 */
export const useRecentMachineActions = ({
  onDeviceStart,
  onCloned
}: {
  /** Opens a device that starts. Its page then says how the start went, so a failure is not reported here too. */
  onDeviceStart?: (app: RecentApp) => void
  /** The account's own copy of a device opens. */
  onCloned?: () => void
} = {}): RecentMachineActions => {
  const t = useTranslations('sharedUi.machineActions')
  const tFailure = useTranslations('applications.list.toast')
  const failureText = useFailureText()
  const isAdmin = useShellUser()?.isPlatformAdmin
  const changed = { onChanged: notifyRecentAppsUpdated, onDeleted: notifyRecentAppsUpdated }
  const containers = useContainerActions(changed)
  const remoteDesktops = useRemoteDesktopActions(changed)
  const virtualMachines = useVirtualMachineActions({
    runner: useVirtualMachineActionRunner(),
    isAdmin,
    onDeleted: notifyRecentAppsUpdated
  })
  const deviceGroups = useDeviceActionGroups({ onCloned })
  const [asked, setAsked] = useState<AskedDeviceAction<RecentApp> | null>(null)
  /** The Android device changes that wait for an answer, and the entries on their way out of the list. */
  const [working, setWorking] = useState<ReadonlyMap<string, DeviceRequest | 'dismiss'>>(new Map())

  const change = async (
    { id }: RecentApp,
    action: DeviceRequest | 'dismiss',
    request: () => Promise<void>,
    onFailure: (error: unknown) => void
  ) => {
    if (working.has(id)) return
    setWorking(current => new Map(current).set(id, action))
    try {
      await request()
      notifyRecentAppsUpdated()
    } catch (error) {
      onFailure(error)
    } finally {
      setWorking(current => {
        const next = new Map(current)
        next.delete(id)
        return next
      })
    }
  }
  const failed = (title: string) => (error: unknown) =>
    toast({ title, ...failureText.toastFields(error), variant: 'danger' })
  const changeDevice = (app: RecentApp, action: DeviceRequest) =>
    change(
      app,
      action,
      async () => void unwrapActionResult<unknown>(await deviceRequests[action](app.id)),
      error => {
        if (action !== 'start' || !onDeviceStart) failed(tFailure(`${action}Failed`))(error)
      }
    )
  const dismiss = (app: RecentApp) =>
    change(
      app,
      'dismiss',
      async () => void unwrapActionResult(await dismissRecentAppAction(app.id)),
      failed(t('removeFromRecentFailed'))
    )

  const startOf = (app: RecentApp) =>
    app.canStart && isAppStartable(app.status)
      ? () => {
          onDeviceStart?.(app)
          void changeDevice(app, 'start')
        }
      : undefined

  const ownGroups = (app: RecentApp): MachineActionGroup[] => {
    const { machine } = app
    if (machine) {
      switch (machine.kind) {
        case 'vm':
          return virtualMachines.groupsFor(machine.target, machine.abilities)
        case 'container':
          return containers.groupsFor(machine.target, machine.abilities)
        case 'remote':
          return remoteDesktops.groupsFor(machine.target, machine.abilities, { available: machine.available })
      }
    }
    const open = { id: 'open', label: t('open'), icon: IconAppWindow, href: app.href ?? appResourceHref(app.id) }
    if (app.connectionHref)
      return machineActionGroups({
        open: [open],
        edit: [{ id: 'connection', label: t('connection'), icon: IconPlugConnected, href: app.connectionHref }]
      })
    if (app.vm || app.workspace || app.remote) return machineActionGroups({ open: [open] })
    const ask = (action: AskedDeviceAction['action']) => () => setAsked({ action, device: app })
    return deviceGroups(app, {
      // An entry names its owner only when that is somebody else, whose screen nobody watches.
      liveScreen: !app.ownerDisplayName && app.status === 'running' && app.statusKey !== 'stopping',
      canClone: !!app.canClone,
      busy: working.has(app.id) || app.statusKey === 'stopping',
      start: startOf(app),
      stop: app.canStop && app.status === 'running' ? ask('stop') : undefined,
      remove: app.canDelete ? ask('delete') : undefined
    })
  }

  return {
    startOf,
    isStarting: id => working.get(id) === 'start',
    groupsFor: app =>
      withMachineActions(ownGroups(app), 'edit', [
        {
          id: 'removeFromRecent',
          label: t('removeFromRecent'),
          icon: IconHistoryOff,
          disabled: working.has(app.id),
          onSelect: () => void dismiss(app)
        }
      ]),
    dialogs: (
      <>
        {containers.dialogs}
        {remoteDesktops.dialogs}
        {virtualMachines.dialogs}
        <DeviceActionDialog
          asked={asked}
          removesData={!!asked?.device.deleteRemovesData}
          pending={asked !== null && working.has(asked.device.id)}
          onClose={() => setAsked(null)}
          onConfirm={() => {
            if (asked) void changeDevice(asked.device, asked.action).then(() => setAsked(null))
          }}
        />
      </>
    )
  }
}
