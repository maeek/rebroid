'use client'

import type { ComponentProps, ReactNode } from 'react'
import { IconCheck, IconLoader2, IconRefresh } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ActionStateContent } from '@/components/ui/action-state-content'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useRefreshConfirmation, type RefreshResult } from '@/hooks/use-refresh-confirmation'
import { cn } from '@/lib/utils'
import actionMotion from '@/components/ui/action-motion.module.css'

export const PlatformPageRefreshButton = ({
  isRefreshing,
  onRefresh,
  label: labelProp,
  disabled,
  refreshResult,
  className,
  variant = 'secondary',
  showLabel = false,
  pendingLabel,
  size = 'icon-md'
}: {
  /**
   * Has to turn true in the click itself, or the refresh is never confirmed. A query's `isFetching` turns true only
   * after it: use `useRefreshAction`, `useRouterRefresh` or `useInventoryRefresh`.
   */
  isRefreshing?: boolean
  onRefresh: () => void
  label?: string
  disabled?: boolean
  refreshResult?: RefreshResult
  className?: string
  variant?: ComponentProps<typeof Button>['variant']
  /** Shows the label next to the icon in a small button instead of an icon button with a tooltip. */
  showLabel?: boolean
  /** The labelled button's text while refreshing. */
  pendingLabel?: ReactNode
  /** The icon button's size, to match neighbouring icon buttons. */
  size?: 'icon-sm' | 'icon-md'
}) => {
  const t = useTranslations('sharedUi.refresh')
  const label = labelProp ?? t('action')
  const { confirmed, begin } = useRefreshConfirmation(Boolean(isRefreshing), refreshResult)
  const refresh = () => {
    begin()
    onRefresh()
  }
  if (showLabel)
    return (
      <MutationButton
        type='button'
        size='sm'
        variant={variant}
        className={className}
        disabled={disabled}
        pending={isRefreshing}
        pendingLabel={pendingLabel}
        success={refreshResult ? confirmed : undefined}
        successLabel={t('updated')}
        onClick={refresh}
      >
        <IconRefresh
          aria-hidden
          className='size-4'
        />
        {label}
      </MutationButton>
    )
  let state = 'idle'
  if (isRefreshing) state = 'pending'
  else if (confirmed) state = 'confirmed'
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type='button'
            variant={variant}
            size={size}
            className={cn(actionMotion.control, className)}
            data-feedback={state === 'confirmed' ? 'success' : undefined}
            aria-label={label}
            aria-busy={isRefreshing || undefined}
            disabled={disabled || isRefreshing}
            onClick={refresh}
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
        <TooltipContent>{confirmed ? t('updated') : label}</TooltipContent>
      </Tooltip>
      <span
        aria-live='polite'
        aria-atomic='true'
        className='sr-only'
      >
        {confirmed ? t('updated') : ''}
      </span>
    </>
  )
}
