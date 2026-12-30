'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { IconArrowBackUp, IconCheck, IconChevronDown, IconListDetails } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import styles from './unsaved-changes-bar.module.css'
import takeover from '@/shared/ui/page/mobile-chrome-takeover.module.css'

/** How long a save runs before the bar offers to hide while it finishes. */
export const SLOW_SAVE_MS = 2500

type BarState = 'dirty' | 'saving' | 'saved'

/**
 * The single save surface of a settings form. It shows only while the draft differs from what is saved, and briefly
 * confirms a successful save. On narrow screens it takes the mobile navigation's place.
 */
export const UnsavedChangesBar = ({
  saveLabel,
  floating = false,
  changeCount,
  saving = false,
  saved = false,
  disabled = false,
  saveDisabled = false,
  form,
  note,
  onSave,
  onReview,
  onDiscard
}: {
  saveLabel?: string
  floating?: boolean
  changeCount: number
  saving?: boolean
  saved?: boolean
  /** Blocks saving while another operation runs. Discard stays available. */
  disabled?: boolean
  saveDisabled?: boolean
  /** Submit this form id instead of calling onSave. */
  form?: string
  /** When the changes take effect, such as "Applies on next start". Hidden on narrow screens. */
  note?: string
  onSave?: () => void
  /** Shows what the changes are, for a form where they are easy to lose sight of. */
  onReview?: () => void
  onDiscard: () => void
}) => {
  const t = useTranslations('sharedUi.unsavedChangesBar')
  const changesLabel = t('changes', { count: Math.max(changeCount, 1) })
  const dirty = changeCount > 0
  const [slowSave, setSlowSave] = useState(false)
  const [hidden, setHidden] = useState(false)
  const acknowledgingSave = saving || (saved && !dirty)

  // Hiding lasts until the save is acknowledged. A failed save leaves changes behind and brings the bar back.
  if (hidden && !acknowledgingSave) setHidden(false)

  useEffect(() => {
    if (!saving) return
    const timer = window.setTimeout(() => setSlowSave(true), SLOW_SAVE_MS)
    return () => {
      window.clearTimeout(timer)
      setSlowSave(false)
    }
  }, [saving])

  if ((!dirty && !saving && !saved) || hidden) return null

  let state: BarState = 'saved'
  if (dirty) state = 'dirty'
  if (saving) state = 'saving'

  const dirtyContent = (
    <>
      <span
        aria-hidden='true'
        className='size-2 shrink-0 rounded-full bg-warning'
      />
      <span className='truncate'>{changesLabel}</span>
      {note ? <span className='truncate text-foreground-muted max-lg:hidden'>{`· ${note}`}</span> : null}
    </>
  )
  const savingContent = <span className='truncate text-foreground-muted'>{t('saving')}</span>
  const savedContent = <span className='truncate'>{t('saved')}</span>
  const content: Record<BarState, ReactNode> = { dirty: dirtyContent, saving: savingContent, saved: savedContent }
  // Each state's text, drawn invisibly in CSS, so the bar keeps the width of its longest message.
  const sizerLabels = [
    note ? t('changesWithNote', { changes: changesLabel, note }) : changesLabel,
    t('saving'),
    t('saved')
  ]

  let action: ReactNode = null
  if (state === 'dirty') {
    action = (
      <>
        {onReview ? (
          <SideAction
            icon={IconListDetails}
            label={t('review')}
            onClick={onReview}
          />
        ) : null}
        <SideAction
          icon={IconArrowBackUp}
          label={t('discard')}
          onClick={onDiscard}
        />
      </>
    )
  } else if (state === 'saving' && slowSave) {
    action = (
      <SideAction
        icon={IconChevronDown}
        label={t('hide')}
        onClick={() => setHidden(true)}
      />
    )
  }

  return (
    <div
      className={cn(styles.dock, takeover.dock, floating && styles.floatingDock)}
      data-mobile-chrome-takeover=''
    >
      <div
        role='region'
        aria-label={t('region')}
        data-state={state}
        className={cn(
          styles.bar,
          takeover.surface,
          'flex items-center rounded-full border border-surface-border/40 bg-surface-elevated py-1.5 pr-1.5 pl-4 text-sm shadow-floating oled:border-surface-border/70',
          'max-lg:px-2 max-lg:py-0'
        )}
      >
        <span className={styles.message}>
          <span
            role='status'
            aria-live='polite'
            className={styles.messageText}
          >
            <span
              key={state}
              className={styles.messageContent}
            >
              {content[state]}
            </span>
          </span>
          {sizerLabels.map(label => (
            <span
              key={label}
              aria-hidden='true'
              data-label={label}
              className={styles.messageSizer}
            />
          ))}
        </span>
        <span
          className={styles.side}
          data-collapsed={action ? undefined : ''}
        >
          <span className={styles.sideInner}>{action}</span>
        </span>
        {state === 'saved' ? (
          <span
            aria-hidden='true'
            className={cn(
              styles.save,
              styles.saved,
              'grid place-items-center rounded-full bg-primary text-primary-foreground'
            )}
          >
            <IconCheck className='size-5' />
          </span>
        ) : (
          <Button
            size='sm'
            type={form ? 'submit' : 'button'}
            form={form}
            aria-busy={saving || undefined}
            disabled={saving || disabled || saveDisabled || !dirty}
            onClick={form ? undefined : onSave}
            className={cn(
              styles.save,
              'relative overflow-hidden',
              'aria-busy:border-transparent aria-busy:bg-primary/10 aria-busy:px-0 aria-busy:opacity-100'
            )}
          >
            <span className={styles.saveLabel}>{saveLabel ?? t('save')}</span>
            <svg
              aria-hidden='true'
              viewBox='0 0 40 40'
              className={styles.ring}
            >
              <circle
                cx='20'
                cy='20'
                r='16'
                className='stroke-primary/25'
              />
              <circle
                cx='20'
                cy='20'
                r='16'
                pathLength={100}
                className={cn(styles.arc, 'stroke-primary')}
              />
            </svg>
          </Button>
        )}
      </div>
    </div>
  )
}

const SideAction = ({
  icon: Icon,
  label,
  onClick
}: {
  icon: typeof IconArrowBackUp
  label: string
  onClick: () => void
}) => (
  <Button
    type='button'
    variant='ghost'
    size='sm'
    onClick={onClick}
    className='max-lg:size-10 max-lg:rounded-full max-lg:bg-surface-band max-lg:p-0 max-lg:has-[>svg]:px-0'
  >
    <Icon
      aria-hidden='true'
      className='size-5 lg:hidden'
    />
    <span className='max-lg:sr-only'>{label}</span>
  </Button>
)
