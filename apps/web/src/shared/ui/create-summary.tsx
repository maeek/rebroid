'use client'

import { useState, type ReactNode } from 'react'
import { IconArrowBackUp, IconChevronUp } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog'
import { cn } from '@/lib/utils'
import takeover from '@/shared/ui/page/mobile-chrome-takeover.module.css'

/** The container a create page lays itself out by. It holds the grid below. */
export const createPageClassName = '@container/create w-full min-w-0 pb-16'

/** The form of a create page with its summary: beside it on wide pages, under it as a bar elsewhere. */
export const createPageGridClassName =
  'grid min-w-0 items-start gap-6 lg:@min-[60rem]/create:grid-cols-[minmax(0,1fr)_20rem] @min-[80rem]/create:grid-cols-[minmax(0,1fr)_22rem] lg:@min-[60rem]/create:gap-8'

type CreateSummaryProps = {
  label: string
  /** The name of the dialog that opens from the bar. */
  detailsTitle: string
  /** What will be created, with any secondary actions. `close` leaves the dialog the details may be in. */
  details: (close: () => void) => ReactNode
  /** One line for the bar: the next step, or what is about to be created. */
  status: string
  tone: 'success' | 'warning'
  /** Shown under the button of the card. */
  hint?: ReactNode
  action: {
    label: string
    /** For the bar. */
    shortLabel: string
    pending: boolean
    pendingLabel: string
    disabled: boolean
    /** Submit this form id instead of calling onClick. */
    form?: string
    onClick?: () => void
  }
  /** Narrow screens: whether the bar shows, in the mobile navigation's place. */
  takesOver?: boolean
  /** Starts over from a blank form. */
  onDiscard?: () => void
}

/**
 * What a create page will make, and the button that makes it. A sticky card beside the form on wide desktop pages;
 * elsewhere a bar pinned to the bottom, in the mobile navigation's place on narrow screens, which opens the same
 * details in a dialog or drawer.
 */
export const CreateSummary = ({
  label,
  detailsTitle,
  details,
  status,
  tone,
  hint,
  action,
  takesOver = true,
  onDiscard
}: CreateSummaryProps) => {
  const t = useTranslations('sharedUi.createSummary')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const button = {
    type: action.form ? 'submit' : 'button',
    form: action.form,
    pending: action.pending,
    pendingLabel: action.pendingLabel,
    disabled: action.disabled
  } as const

  return (
    <aside
      aria-label={label}
      data-mobile-chrome-takeover={takesOver ? '' : undefined}
      className={cn(
        takeover.dock,
        !takesOver && 'max-lg:hidden',
        'sticky bottom-[calc(var(--console-bottom-inset)+1rem)] z-20 min-w-0',
        'lg:@min-[60rem]/create:top-[calc(var(--console-top-inset)+1rem)] lg:@min-[60rem]/create:bottom-auto lg:@min-[60rem]/create:self-start'
      )}
    >
      <div
        className={cn(
          takeover.surface,
          'flex min-w-0 items-center gap-2 rounded-full border border-surface-border/40 bg-surface-elevated py-1.5 pr-1.5 shadow-floating oled:border-surface-border/70 max-lg:pr-2',
          onDiscard ? 'pl-1.5 max-lg:pl-2' : 'pl-4',
          'lg:@min-[60rem]/create:grid lg:@min-[60rem]/create:gap-5 lg:@min-[60rem]/create:rounded-panel lg:@min-[60rem]/create:border-0 lg:@min-[60rem]/create:bg-surface-editor lg:@min-[60rem]/create:p-5 lg:@min-[60rem]/create:shadow-none'
        )}
      >
        <div className='hidden lg:@min-[60rem]/create:contents'>{details(() => {})}</div>
        <div className='flex min-w-0 flex-1 items-center gap-2 lg:@min-[60rem]/create:grid lg:@min-[60rem]/create:gap-2'>
          {onDiscard ? (
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label={t('discard')}
              className='shrink-0 bg-surface-band max-lg:size-10 lg:@min-[60rem]/create:hidden'
              onClick={onDiscard}
            >
              <IconArrowBackUp
                aria-hidden='true'
                className='size-5'
              />
            </Button>
          ) : null}
          <p
            role='status'
            aria-live='polite'
            className={cn(
              'flex min-w-0 flex-1 items-center gap-2 text-sm lg:@min-[60rem]/create:order-last lg:@min-[60rem]/create:justify-center lg:@min-[60rem]/create:text-xs lg:@min-[60rem]/create:text-foreground-muted',
              !hint && 'lg:@min-[60rem]/create:hidden'
            )}
          >
            <span
              aria-hidden='true'
              className={cn(
                'size-2 shrink-0 rounded-full lg:@min-[60rem]/create:hidden',
                tone === 'success' ? 'bg-success' : 'bg-warning'
              )}
            />
            <span className='truncate lg:@min-[60rem]/create:hidden'>{status}</span>
            <span className='hidden lg:@min-[60rem]/create:inline'>{hint}</span>
          </p>
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            className='shrink-0 text-foreground-muted hover:text-foreground lg:@min-[60rem]/create:hidden'
            aria-label={t('showDetails')}
            aria-haspopup='dialog'
            onClick={() => setDetailsOpen(true)}
          >
            <IconChevronUp aria-hidden='true' />
          </Button>
          <ResponsiveDialog
            open={detailsOpen}
            onOpenChange={setDetailsOpen}
          >
            <ResponsiveDialogContent
              drawerClassName='max-h-[85dvh]'
              dialogClassName='max-h-[85dvh] sm:max-w-[30rem]'
            >
              <div className='grid min-h-0 gap-5 overflow-y-auto px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]'>
                <ResponsiveDialogTitle className='sr-only'>{detailsTitle}</ResponsiveDialogTitle>
                {details(() => setDetailsOpen(false))}
                <MutationButton
                  {...button}
                  className='w-full'
                  onClick={() => {
                    setDetailsOpen(false)
                    action.onClick?.()
                  }}
                >
                  {action.label}
                </MutationButton>
              </div>
            </ResponsiveDialogContent>
          </ResponsiveDialog>
          <MutationButton
            {...button}
            size='sm'
            className='shrink-0 max-lg:h-10 max-lg:px-5 lg:@min-[60rem]/create:h-10 lg:@min-[60rem]/create:w-full'
            onClick={action.onClick}
          >
            <span
              aria-hidden='true'
              className='lg:@min-[60rem]/create:hidden'
            >
              {action.shortLabel}
            </span>
            <span className='max-lg:sr-only @max-[60rem]/create:sr-only'>{action.label}</span>
          </MutationButton>
        </div>
      </div>
    </aside>
  )
}
