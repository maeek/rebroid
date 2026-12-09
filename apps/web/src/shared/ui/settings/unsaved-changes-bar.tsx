'use client'

import { IconCircleCheck } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { cn } from '@/lib/utils'
import styles from './unsaved-changes-bar.module.css'

const changesLabel = (count: number) => (count === 1 ? '1 unsaved change' : `${count} unsaved changes`)

/**
 * The single save surface of a settings form. It floats at the bottom of the page only while the draft differs
 * from what is saved, and briefly confirms a successful save.
 */
export const UnsavedChangesBar = ({
  changeCount,
  saving = false,
  saved = false,
  disabled = false,
  saveDisabled = false,
  form,
  onSave,
  onDiscard
}: {
  changeCount: number
  saving?: boolean
  saved?: boolean
  disabled?: boolean
  saveDisabled?: boolean
  /** Submit this form id instead of calling onSave. */
  form?: string
  onSave?: () => void
  onDiscard: () => void
}) => {
  const dirty = changeCount > 0
  if (!dirty && !saving && !saved) return null
  return (
    <div className={styles.dock}>
      <div
        role='region'
        aria-label='Unsaved changes'
        className={cn(
          styles.bar,
          'flex items-center gap-3 rounded-full border border-surface-border/40 bg-surface-elevated py-1.5 pr-1.5 pl-4 text-sm shadow-floating max-sm:inset-x-3 max-sm:justify-between max-sm:gap-2 max-sm:pl-3 oled:border-surface-border/70'
        )}
      >
        <span
          role='status'
          aria-live='polite'
          className='flex min-w-0 items-center gap-2 truncate whitespace-nowrap'
        >
          {dirty || saving ? (
            <>
              <span
                aria-hidden='true'
                className='size-2 shrink-0 rounded-full bg-warning'
              />
              {changesLabel(Math.max(changeCount, 1))}
            </>
          ) : (
            <>
              <IconCircleCheck
                aria-hidden='true'
                className='size-4 text-success'
              />
              Changes saved
            </>
          )}
        </span>
        {dirty || saving ? (
          <span className='flex shrink-0 items-center gap-1'>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              disabled={disabled || saving}
              onClick={onDiscard}
            >
              Discard
            </Button>
            <MutationButton
              size='sm'
              type={form ? 'submit' : 'button'}
              form={form}
              pending={saving}
              pendingLabel='Saving…'
              disabled={disabled || saveDisabled || !dirty}
              onClick={form ? undefined : onSave}
            >
              Save changes
            </MutationButton>
          </span>
        ) : null}
      </div>
    </div>
  )
}
