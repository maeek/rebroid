'use client'

import { isAppInProgress } from '@/shared/model/applications/app-gallery-status'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { RuntimeActionPhase } from '@/features/applications/viewer/actions/app-viewer-power-action/types'

export type PrimaryLabelKey = Exclude<RuntimeActionPhase, null> | 'running' | 'idle'

/** Every label the primary power button can show, in the order it renders them for a stable width. */
export const primaryLabelKeys: readonly PrimaryLabelKey[] = [
  'starting',
  'stopping',
  'restarting',
  'recreating',
  'running',
  'idle'
]

export const getPowerActionViewState = ({
  actionPhase,
  app,
  canStart,
  canStop,
  isRunningAction
}: {
  actionPhase: RuntimeActionPhase
  app?: AppDefinition
  canStart: boolean
  canStop: boolean
  isRunningAction: boolean
}) => {
  const isStopping = app?.lifecycleStage === 'stopping'
  const isBusy = Boolean(app && isAppInProgress(app.status, app.lifecycleStage))
  const dialogDisabled = !app || isBusy || isRunningAction
  let labelKey: PrimaryLabelKey = app?.running ? 'running' : 'idle'
  if (isStopping) labelKey = 'stopping'

  return {
    canRunPrimary: app?.running ? canStop : canStart,
    dialogDisabled,
    isBusy,
    primaryLabelKey: actionPhase ?? labelKey,
    primaryVariant: app?.running ? ('secondary' as const) : ('primary' as const)
  }
}
