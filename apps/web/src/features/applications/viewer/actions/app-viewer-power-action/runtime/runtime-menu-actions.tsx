'use client'

import { IconPlayerPlayFilled, IconPlayerStopFilled, IconReplace, IconRestore } from '@tabler/icons-react'
import { isAppStartable } from '@/shared/model/applications/app-gallery-status'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { RuntimeMenuAction } from '@/features/applications/viewer/actions/app-viewer-power-action/types'
import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'

/** The runtime group of the device actions menu; `t` is the `viewer.actions.power` translator. */
export const createRuntimeMenuActions = (
  t: ViewerTranslator<'viewer.actions.power'>,
  {
    app,
    canStart,
    canSwitchProfile,
    canStop,
    onStartDefaults,
    onStartProfile,
    onStop,
    onRestart,
    onRecreate
  }: {
    app?: AppDefinition
    canStart: boolean
    canSwitchProfile: boolean
    canStop: boolean
    onStartDefaults: () => void
    onStartProfile: () => void
    onStop: () => void
    onRestart: () => void
    onRecreate: () => void
  }
): RuntimeMenuAction[] => {
  const actions: RuntimeMenuAction[] = []
  const stopped = Boolean(app && !app.running)
  const running = Boolean(app?.running)

  if (canStart) {
    actions.push({
      key: 'start-defaults',
      label: t('startDefaults'),
      icon: <IconPlayerPlayFilled className='size-4' />,
      disabled: !stopped,
      startsRuntime: true,
      onSelect: onStartDefaults
    })
    if (canSwitchProfile) {
      actions.push({
        key: 'start-profile',
        label: t('startProfile'),
        icon: <IconPlayerPlayFilled className='size-4' />,
        disabled: !stopped,
        startsRuntime: true,
        onSelect: onStartProfile
      })
    }
  }
  if (canStop) {
    actions.push({
      key: 'stop',
      label: t('primary.running'),
      icon: <IconPlayerStopFilled className='size-4' />,
      disabled: !running,
      startsRuntime: false,
      onSelect: onStop
    })
  }
  if (canStart && canStop) {
    const canRecreate = stopped && app?.lifecycleStage !== 'stopping' && isAppStartable(app?.status)
    actions.push(
      {
        key: 'restart',
        label: t('restart'),
        icon: <IconRestore className='size-4' />,
        disabled: !running,
        startsRuntime: true,
        onSelect: onRestart
      },
      {
        key: 'recreate',
        label: t('recreateMenu'),
        icon: <IconReplace className='size-4' />,
        disabled: !canRecreate,
        startsRuntime: true,
        onSelect: onRecreate
      }
    )
  }
  return actions
}
