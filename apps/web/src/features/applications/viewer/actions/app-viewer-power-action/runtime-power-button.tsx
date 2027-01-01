'use client'

import { useState } from 'react'
import { IconLoader2, IconPlayerPlayFilled, IconPlayerStopFilled } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ActionStateContent } from '@/components/ui/action-state-content'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import { powerPhases } from './power-actions'
import { useRuntimePowerActionContext } from './runtime-power-action-context'
import motion from '@/components/ui/action-motion.module.css'

/** Every label the button can show, in the order it renders them for a stable width. */
const labelKeys = [...Object.values(powerPhases), 'running', 'idle'] as const

/**
 * The header's Start or Stop button. Further runtime actions live in the device actions menu. A `startBlockedReason`
 * blocks Start, not Stop, and explains why in a tooltip. The blocked button stays focusable with `aria-disabled`, so
 * keyboard and pointer users can still read the reason. On a phone the button is in the bar of the page.
 */
export const RuntimePowerButton = ({ startBlockedReason }: { startBlockedReason?: string }) => {
  const t = useTranslations('viewer.actions.power.primary')
  const { app, canRunPrimary, isWorking, runningAction, onPrimaryAction } = useRuntimePowerActionContext()
  let labelKey: (typeof labelKeys)[number] = app?.running ? 'running' : 'idle'
  if (runningAction) labelKey = powerPhases[runningAction]
  else if (app?.lifecycleStage === 'stopping') labelKey = 'stopping'
  const startBlocked = Boolean(startBlockedReason) && !app?.running
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const disabled = !app || !canRunPrimary || isWorking

  return (
    <PageBarAction
      place='heading'
      icon={app?.running ? IconPlayerStopFilled : IconPlayerPlayFilled}
      label={t(labelKey)}
      accent={!app?.running}
      pending={labelKey !== 'running' && labelKey !== 'idle'}
      disabled={disabled || startBlocked}
      title={startBlocked ? startBlockedReason : undefined}
      onClick={onPrimaryAction}
    >
      <Tooltip
        open={startBlocked && tooltipOpen}
        onOpenChange={setTooltipOpen}
      >
        <TooltipTrigger asChild>
          <Button
            aria-busy={isWorking || undefined}
            aria-disabled={startBlocked || undefined}
            variant={app?.running ? 'secondary' : 'primary'}
            disabled={disabled}
            className={cn(motion.control, startBlocked && 'cursor-not-allowed opacity-50')}
            onClick={startBlocked ? undefined : onPrimaryAction}
          >
            <ActionStateContent
              state={labelKey}
              states={labelKeys.map(key => {
                let icon = (
                  <IconLoader2
                    aria-hidden
                    className={key === labelKey ? 'size-4 motion-safe:animate-spin' : 'size-4'}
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
                      {t(key)}
                    </>
                  )
                }
              })}
            />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{startBlockedReason}</TooltipContent>
      </Tooltip>
    </PageBarAction>
  )
}
