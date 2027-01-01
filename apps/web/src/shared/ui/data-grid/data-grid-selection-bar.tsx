'use client'

import { createContext, useContext, useEffectEvent, useLayoutEffect, useRef, type ReactNode } from 'react'
import { IconCheckbox, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { animateIfAllowed, easeOutStrong, useLeaving } from '@/hooks/use-leaving'
import { cn } from '@/lib/utils'
import { useMobileChromeTakeover } from '@/shared/ui/page/use-mobile-chrome-takeover'
import takeover from '@/shared/ui/page/mobile-chrome-takeover.module.css'
import styles from '@/shared/ui/page/page-toolbar.module.css'

export const DataGridSelectionContext = createContext<ReactNode>(null)

export function DataGridSelectionSlot() {
  return useContext(DataGridSelectionContext)
}

type Selected = { count: number; actions: ReactNode }

/**
 * Lets the last rows of a list that fills the page move out from under the bar. A list that ends above the bar stays as
 * it is.
 */
const makeRoom = (bar: HTMLElement) => {
  const viewport = bar.closest('[data-slot="data-grid"]')?.querySelector<HTMLElement>('[data-grid-viewport="fill"]')
  if (!viewport || viewport.getBoundingClientRect().bottom <= bar.getBoundingClientRect().top) return
  viewport.dataset.selectionRoom = ''
  return () => {
    delete viewport.dataset.selectionRoom
  }
}

/** A pill over the end of the grid, which takes no room from it. */
const FloatingSelectionBar = ({ selected, onClear }: { selected: Selected | null; onClear?: () => void }) => {
  const t = useTranslations('sharedUi.dataGrid')
  const mobileTakeover = useMobileChromeTakeover()
  const barRef = useRef<HTMLDivElement>(null)
  const { shown, leaving, gone } = useLeaving(selected)
  const active = selected !== null
  const isGone = useEffectEvent(gone)

  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar || !leaving) return
    // The navigation takes its place back at once.
    const animation = mobileTakeover
      ? null
      : animateIfAllowed(bar, [{ opacity: 0, translate: '0 0.5rem' }], {
          duration: 150,
          easing: easeOutStrong,
          fill: 'forwards'
        })
    if (!animation) {
      isGone()
      return
    }
    animation.onfinish = () => isGone()
    return () => animation.cancel()
  }, [leaving, mobileTakeover])
  useLayoutEffect(() => {
    if (active && barRef.current && !mobileTakeover) return makeRoom(barRef.current)
  }, [active, mobileTakeover])

  const bar = (
    <div
      ref={barRef}
      role='group'
      aria-label={t('selectionActions')}
      data-active={shown ? '' : undefined}
      inert={leaving}
      // While rows are selected on mobile, the bar takes the navigation's place.
      data-mobile-chrome-takeover={active ? '' : undefined}
      className={cn(styles.floatingSelectionBar, active && [takeover.dock, takeover.surface], !shown && 'sr-only')}
    >
      {shown && onClear ? (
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
        className={cn(shown ? styles.floatingSelectionCount : 'sr-only', 'tabular-nums')}
      >
        {shown ? t('selected', { count: shown.count }) : ''}
      </span>
      {shown ? (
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
            {shown.actions}
          </div>
        </>
      ) : null}
    </div>
  )
  // In the navigation's place the bar must escape the grid's size container, which would anchor its fixed position.
  if (active && mobileTakeover) return createPortal(bar, document.body)
  return <div className={styles.floatingSelection}>{bar}</div>
}

export function DataGridSelectionBar({
  active,
  count,
  idle,
  sticky = false,
  floating = false,
  onClear,
  children
}: {
  active: boolean
  count: number
  /** Shown while nothing is selected. Defaults to a hint about selecting rows. */
  idle?: ReactNode
  sticky?: boolean
  /** Grids: no idle hint; while rows are selected the bar lies over the end of the grid, or below a short one. */
  floating?: boolean
  /** Floating bars: clears the selection, which also gives the mobile navigation back. */
  onClear?: () => void
  children: ReactNode
}) {
  const t = useTranslations('sharedUi.dataGrid')
  const idleText = idle === undefined ? t('selectIdle') : idle
  if (floating) {
    return (
      <FloatingSelectionBar
        selected={active ? { count, actions: children } : null}
        onClear={onClear}
      />
    )
  }
  return (
    <div
      role='group'
      aria-label={t('selectionActions')}
      data-active={active || undefined}
      className={cn(
        styles.selectionBar,
        // Hick's law: on phones the idle hint is one more thing to read beside the row checkboxes, so it waits for a selection.
        !active && 'max-sm:hidden',
        active && sticky && 'max-sm:sticky max-sm:top-0 max-sm:z-10'
      )}
    >
      <IconCheckbox
        aria-hidden
        className='size-4 shrink-0'
      />
      <span
        aria-live='polite'
        aria-atomic='true'
        className='shrink-0 text-sm tabular-nums empty:sr-only'
      >
        {active ? t('selected', { count }) : idleText}
      </span>
      {active && <div className={styles.selectionActions}>{children}</div>}
    </div>
  )
}
