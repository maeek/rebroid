'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { IconCheckbox, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useMobileChromeTakeover } from '@/shared/ui/page/use-mobile-chrome-takeover'
import takeover from '@/shared/ui/page/mobile-chrome-takeover.module.css'
import styles from '@/shared/ui/page/page-toolbar.module.css'

export const DataGridSelectionContext = createContext<ReactNode>(null)

export function DataGridSelectionSlot() {
  return useContext(DataGridSelectionContext)
}

export function DataGridSelectionBar({
  active,
  count,
  idle,
  sticky = false,
  floating = false,
  toggle,
  heading,
  onClear,
  children
}: {
  active: boolean
  count: number
  /** Shown while nothing is selected; `null` shows nothing. Defaults to a hint about selecting rows. */
  idle?: ReactNode
  sticky?: boolean
  /** Grids: no idle hint; while rows are selected the bar floats at the bottom of the screen. */
  floating?: boolean
  toggle?: ReactNode
  heading?: ReactNode
  /** Floating bars: clears the selection, which also gives the mobile navigation back. */
  onClear?: () => void
  children: ReactNode
}) {
  const t = useTranslations('sharedUi.dataGrid')
  const idleText = idle === undefined ? t('selectIdle') : idle
  const mobileTakeover = useMobileChromeTakeover()
  if (floating) {
    const bar = (
      <div
        role='group'
        aria-label={t('selectionActions')}
        data-active={active || undefined}
        // While rows are selected on mobile, the bar takes the navigation's place.
        data-mobile-chrome-takeover={active ? '' : undefined}
        className={cn(styles.floatingSelectionBar, active && [takeover.dock, takeover.surface], !active && 'sr-only')}
      >
        {active && onClear ? (
          <Button
            type='button'
            variant='ghost'
            size='icon-md'
            aria-label={t('clearSelection')}
            className='shrink-0 max-lg:size-10 max-lg:bg-surface-band'
            onClick={onClear}
          >
            <IconX
              aria-hidden
              className='size-5'
            />
          </Button>
        ) : null}
        <span
          aria-live='polite'
          aria-atomic='true'
          className={cn(active ? styles.floatingSelectionCount : 'sr-only', 'tabular-nums')}
        >
          {active ? t('selected', { count }) : ''}
        </span>
        {active && (
          <>
            <span
              aria-hidden
              className={styles.floatingSelectionDivider}
            />
            {/* On a phone the actions scroll sideways rather than push the bar past the screen. */}
            <div
              className={cn(
                styles.selectionActions,
                'max-lg:min-w-0 max-lg:overflow-x-auto max-lg:[scrollbar-width:none]'
              )}
            >
              {children}
            </div>
          </>
        )}
      </div>
    )
    // In the navigation's place the bar must escape the grid's size container, which would anchor its fixed position.
    return active && mobileTakeover ? createPortal(bar, document.body) : bar
  }
  return (
    <div
      role='group'
      aria-label={t('selectionActions')}
      data-active={active || undefined}
      className={cn(
        styles.selectionBar,
        toggle && styles.compactSelectionBar,
        // Hick's law: on phones the idle hint is one more thing to read beside the row checkboxes, so it waits for a selection.
        !active && !toggle && !heading && 'max-sm:hidden',
        active && sticky && 'max-sm:sticky max-sm:top-0 max-sm:z-10'
      )}
    >
      {heading}
      {!heading && !toggle && (
        <IconCheckbox
          aria-hidden
          className='size-4 shrink-0'
        />
      )}
      <span
        aria-live='polite'
        aria-atomic='true'
        className='shrink-0 text-sm tabular-nums empty:sr-only'
      >
        {active ? t('selected', { count }) : idleText}
      </span>
      {active && <div className={styles.selectionActions}>{children}</div>}
      {toggle}
    </div>
  )
}
