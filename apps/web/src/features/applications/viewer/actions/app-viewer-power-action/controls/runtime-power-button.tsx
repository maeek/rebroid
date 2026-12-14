'use client'

import { IconLoader2, IconPlayerPlayFilled, IconPlayerStopFilled } from '@tabler/icons-react'
import { ActionStateContent } from '@/components/ui/action-state-content'
import { Button } from '@/components/ui/button'
import { runtimeActionLabels } from '@/features/applications/viewer/actions/app-viewer-power-action/runtime/runtime-view-state'
import { useRuntimePowerActionContext } from '@/features/applications/viewer/actions/app-viewer-power-action/runtime-power-action-context'
import motion from '@/components/ui/action-motion.module.css'

/** The header's Start or Stop button. Further runtime actions live in the device actions menu. */
export const RuntimePowerButton = () => {
  const { app, canRunPrimary, isBusy, isRunningAction, primaryLabel, primaryVariant, onPrimaryAction } =
    useRuntimePowerActionContext()

  return (
    <Button
      aria-busy={isBusy || isRunningAction || undefined}
      variant={primaryVariant}
      disabled={!app || !canRunPrimary || isBusy || isRunningAction}
      className={motion.control}
      onClick={onPrimaryAction}
    >
      <ActionStateContent
        state={primaryLabel}
        states={Object.values(runtimeActionLabels).map(label => {
          let icon = (
            <IconLoader2
              aria-hidden
              className={label === primaryLabel ? 'size-4 motion-safe:animate-spin' : 'size-4'}
            />
          )
          if (label === runtimeActionLabels.idle)
            icon = (
              <IconPlayerPlayFilled
                aria-hidden
                className='size-4'
              />
            )
          if (label === runtimeActionLabels.running)
            icon = (
              <IconPlayerStopFilled
                aria-hidden
                className='size-4'
              />
            )
          return {
            key: label,
            content: (
              <>
                {icon}
                {label}
              </>
            )
          }
        })}
      />
    </Button>
  )
}
