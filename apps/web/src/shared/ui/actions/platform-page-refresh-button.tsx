'use client'

import { useEffect, useState } from 'react'
import { IconCheck, IconLoader2, IconRefresh } from '@tabler/icons-react'
import { ActionStateContent } from '@/components/ui/action-state-content'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useConfirmedFeedback } from '@/hooks/use-confirmed-feedback'
import { cn } from '@/lib/utils'
import actionMotion from '@/components/ui/action-motion.module.css'

export type RefreshResult = { version: unknown; succeeded: boolean }

export const PlatformPageRefreshButton = ({
  isRefreshing,
  onRefresh,
  label = 'Refresh',
  disabled,
  refreshResult,
  className
}: {
  isRefreshing?: boolean
  onRefresh: () => void
  label?: string
  disabled?: boolean
  refreshResult?: RefreshResult
  className?: string
}) => {
  const { confirmation, confirm, reset } = useConfirmedFeedback<boolean>()
  const [attempt, setAttempt] = useState<{ version: unknown } | null>(null)
  const version = refreshResult?.version
  const succeeded = refreshResult?.succeeded
  useEffect(() => {
    if (!attempt || isRefreshing) return
    // A finished transition can still contain stale data or an error fallback.
    if (version !== attempt.version && succeeded) confirm(true)
    setAttempt(null)
  }, [attempt, isRefreshing, version, succeeded, confirm])
  let state = 'idle'
  if (isRefreshing) state = 'pending'
  else if (confirmation) state = 'confirmed'
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type='button'
            variant='secondary'
            size='icon-md'
            className={cn(actionMotion.control, className)}
            data-feedback={state === 'confirmed' ? 'success' : undefined}
            aria-label={label}
            aria-busy={isRefreshing || undefined}
            disabled={disabled || isRefreshing}
            onClick={() => {
              reset()
              setAttempt({ version })
              onRefresh()
            }}
          >
            {/* The icons crossfade with a blur instead of swapping, so refresh, spinner and check read as one control. */}
            <span
              data-refresh-state={state}
              className='contents'
            >
              <ActionStateContent
                state={state}
                states={[
                  {
                    key: 'idle',
                    content: (
                      <IconRefresh
                        aria-hidden
                        className='size-4'
                      />
                    )
                  },
                  {
                    key: 'pending',
                    content: (
                      <IconLoader2
                        aria-hidden
                        className={cn('size-4', isRefreshing && 'motion-safe:animate-spin')}
                      />
                    )
                  },
                  {
                    key: 'confirmed',
                    content: (
                      <IconCheck
                        aria-hidden
                        className='size-4 text-success'
                      />
                    )
                  }
                ]}
              />
            </span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>{confirmation && !isRefreshing ? 'Updated' : label}</TooltipContent>
      </Tooltip>
      <span
        aria-live='polite'
        aria-atomic='true'
        className='sr-only'
      >
        {confirmation && !isRefreshing ? 'Updated' : ''}
      </span>
    </>
  )
}
