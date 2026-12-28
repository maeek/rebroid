'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useApplicationViewerContext } from '@/features/applications/detail/application-viewer-context'
import { applyApplicationPowerAcknowledgement } from '@/features/applications/domain/app-mapper'
import { useRemoveApplicationProfile } from '@/features/applications/manage/use-remove-application-profile'
import { useApplicationActionRunner } from '@/hooks/use-application-action-runner'
import {
  recreateApplicationAction,
  requestApplicationStartAction,
  requestApplicationStopAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { rememberApplicationProfile } from '@/shared/model/application-profile/profile-history'
import { isAppInProgress } from '@/shared/model/applications/app-gallery-status'
import { waitForApplicationStop } from '@/shared/model/applications/wait-for-application-stop'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import { hasPermission } from '@/shared/permissions/permissions'
import { resolveRunLaunchAccess } from '@/shared/permissions/workflows'
import { getNormalizedProfileName, usePowerActionProfileState } from './profile-state'
import { createRuntimeMenuActions } from './runtime-menu-actions'
import type { PowerAction } from './power-actions'
import type { ActionResult } from '@/shared/actions/action-result'
import type { ApplicationPowerAcknowledgement } from '@/shared/contracts/application'

const stopRuntime = async (appId: string, options?: { restart: boolean }) => {
  const acknowledgement = unwrapActionResult(await requestApplicationStopAction(appId, options))
  notifyRecentAppsUpdated()
  return acknowledgement
}

/** The power actions of the open device: what this account may do now, what runs, and which dialog asks about it. */
export const useRuntimePower = () => {
  const t = useTranslations('viewer.actions.power')
  const { app, setApp, permissions, canAttach } = useApplicationViewerContext()
  const removeProfile = useRemoveApplicationProfile()
  const { isRunningAction, runningAction, runAction } = useApplicationActionRunner<PowerAction>()
  const [requestedDialog, setRequestedDialog] = useState<PowerAction | null>(null)
  const profile = usePowerActionProfileState(app, requestedDialog === 'start')

  const { canSwitchProfile, canDeleteProfiles, ...launch } = resolveRunLaunchAccess(permissions)
  const canStart = canAttach && launch.canStart
  const canStop = canAttach && hasPermission(permissions, 'applications:stop')
  // The device or the permissions can change while a dialog is open.
  const allowed: Record<PowerAction, boolean> = {
    start: canStart && canSwitchProfile && !app?.running,
    stop: canStop,
    restart: canStart && canStop,
    recreate: canStart && canStop
  }

  /** Closes the dialog of an action that succeeded. A failure is a toast, and the dialog stays. */
  const run = async (power: PowerAction, title: string, action: (appId: string) => Promise<unknown>) => {
    const succeeded = app !== undefined && (await runAction(() => action(app.id), title, power))
    if (succeeded) setRequestedDialog(null)
    return succeeded
  }

  const showStarted = (result: ActionResult<ApplicationPowerAcknowledgement>) => {
    const command = unwrapActionResult(result)
    setApp(current => {
      if (!app || current?.id !== app.id || current.updatedAt.getTime() > app.updatedAt.getTime()) return current
      return applyApplicationPowerAcknowledgement(current, command)
    })
  }

  const startWithDefaults = () =>
    run('start', t('startFailed'), async id => showStarted(await requestApplicationStartAction(id)))

  const startWithProfile = async () => {
    if (!app) return
    const mode = profile.profileMode
    const name = getNormalizedProfileName(mode, profile.profileName)
    const started = await run('start', t('startFailed'), async id =>
      showStarted(await requestApplicationStartAction(id, { profileMode: mode, profileName: name }))
    )
    if (started) rememberApplicationProfile(app.id, { mode, name })
  }

  const confirm = {
    start: startWithProfile,
    stop: () => run('stop', t('stopFailed'), id => stopRuntime(id)),
    restart: () =>
      run('restart', t('restartFailed'), async id => {
        await waitForApplicationStop(id, await stopRuntime(id, { restart: true }))
        unwrapActionResult(await requestApplicationStartAction(id))
      }),
    recreate: () =>
      run('recreate', t('recreateFailed'), async id => unwrapActionResult(await recreateApplicationAction(id)))
  } satisfies Record<PowerAction, () => Promise<unknown>>

  const deleteProfile = async (name: string) => {
    await removeProfile(name)
    if (profile.profileMode === 'persistent' && profile.profileName.trim() === name.trim())
      profile.setProfileName('default')
  }

  return {
    app,
    canDeleteProfiles,
    canRunPrimary: app?.running ? canStop : canStart,
    /** The app is changing, or one of these actions runs. */
    isWorking: isRunningAction || Boolean(app && isAppInProgress(app.status, app.lifecycleStage)),
    runningAction,
    dialog: requestedDialog && allowed[requestedDialog] ? requestedDialog : null,
    profile,
    menuActions: createRuntimeMenuActions(t, {
      app,
      canStart,
      canStop,
      canSwitchProfile,
      onStartDefaults: () => void startWithDefaults(),
      onAsk: setRequestedDialog
    }),
    closeDialog: () => setRequestedDialog(null),
    confirm: (power: PowerAction) => void confirm[power](),
    deleteProfile,
    /** Stops a running device, or starts it: with a choice of profile for an account that may switch it. */
    onPrimaryAction: () => {
      if (!app) return
      if (app.running) setRequestedDialog('stop')
      else if (canSwitchProfile) setRequestedDialog('start')
      else void startWithDefaults()
    }
  }
}
