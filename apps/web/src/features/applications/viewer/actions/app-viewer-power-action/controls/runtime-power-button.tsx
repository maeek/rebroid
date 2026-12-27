'use client'

import { useState } from 'react'
import { IconLoader2, IconPlayerPlayFilled, IconPlayerStopFilled } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ActionStateContent } from '@/components/ui/action-state-content'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { primaryLabelKeys } from '@/features/applications/viewer/actions/app-viewer-power-action/runtime/runtime-view-state'
import { useRuntimePowerActionContext } from '@/features/applications/viewer/actions/app-viewer-power-action/runtime-power-action-context'
import { cn } from '@/lib/utils'
import { HeaderActionLabel, useInPhoneBar } from '@/shared/ui/device-page/header-action-label'
import motion from '@/components/ui/action-motion.module.css'

/**
 * The header's Start or Stop button. Further runtime actions live in the device actions menu. A `startBlockedReason`
 * blocks Start, not Stop, and explains why in a tooltip. The blocked button stays focusable with `aria-disabled`, so
 * keyboard and pointer users can still read the reason.
 */
export const RuntimePowerButton = ({ startBlockedReason }: { startBlockedReason?: string }) => {
  const t = useTranslations('viewer.actions.power.primary')
  const { app, canRunPrimary, isBusy, isRunningAction, primaryLabelKey, primaryVariant, onPrimaryAction } =
    useRuntimePowerActionContext()
  const startBlocked = Boolean(startBlockedReason) && !app?.running
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const inPhoneBar = useInPhoneBar()

  return (
    <Tooltip
      open={startBlocked && tooltipOpen}
      onOpenChange={setTooltipOpen}
    >
      <TooltipTrigger asChild>
        <Button
          aria-busy={isBusy || isRunningAction || undefined}
          aria-disabled={startBlocked || undefined}
          variant={primaryVariant}
          size={inPhoneBar ? 'icon-md' : 'md'}
          disabled={!app || !canRunPrimary || isBusy || isRunningAction}
          className={cn(motion.control, startBlocked && 'cursor-not-allowed opacity-50')}
          onClick={startBlocked ? undefined : onPrimaryAction}
        >
          <ActionStateContent
            state={primaryLabelKey}
            states={primaryLabelKeys.map(key => {
              let icon = (
                <IconLoader2
                  aria-hidden
                  className={key === primaryLabelKey ? 'size-4 motion-safe:animate-spin' : 'size-4'}
                />
              )
              if (key === 'idle')
                icon = (
                  <IconPlayerPlayFilled
                    aria-hidden
                    className='size-4'
                  />
                )
              if (key === 'running')
                icon = (
                  <IconPlayerStopFilled
                    aria-hidden
                    className='size-4'
                  />
                )
              return {
                key,
                content: (
                  <>
                    {icon}
                    <HeaderActionLabel>{t(key)}</HeaderActionLabel>
                  </>
                )
              }
            })}
          />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{startBlockedReason}</TooltipContent>
    </Tooltip>
  )
}
