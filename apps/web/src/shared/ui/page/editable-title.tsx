'use client'

import { useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'

const focusStyle = 'rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'

export function EditableTitle({
  title,
  label,
  maxLength,
  onRename
}: {
  title: ReactNode
  label: string
  maxLength?: number
  onRename?: (name: string) => void | Promise<void>
}) {
  const t = useTranslations('sharedUi.editableTitle')
  const failureText = useFailureText()
  const [draft, setDraft] = useState<string | null>(null)
  const saving = useRef(false)
  const [pending, setPending] = useState(false)
  const restoreFocus = useRef(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  if (!onRename || typeof title !== 'string') return title

  async function finish(apply: boolean, keyboard = false) {
    if (saving.current) return
    const name = draft?.trim()
    if (apply && name && name !== title) {
      saving.current = true
      setPending(true)
      try {
        const result = onRename?.(name)
        if (result) await result
      } catch (failure) {
        toast({ title: t('saveFailed'), ...failureText.toastFields(failure), variant: 'danger' })
        return
      } finally {
        saving.current = false
        setPending(false)
      }
    }
    restoreFocus.current = keyboard && document.activeElement === inputRef.current
    setDraft(null)
  }
  if (draft !== null)
    return (
      <input
        ref={node => {
          if (node && node !== inputRef.current) {
            node.focus({ preventScroll: true })
            node.select()
            inputRef.current = node
          }
        }}
        aria-label={label}
        aria-busy={pending || undefined}
        readOnly={pending}
        maxLength={maxLength}
        className={cn('w-full min-w-0 bg-transparent p-0', focusStyle)}
        value={draft}
        onChange={event => setDraft(event.target.value)}
        onBlur={() => void finish(true)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return
          event.preventDefault()
          void finish(event.key === 'Enter', true)
        }}
      />
    )
  return (
    <button
      ref={node => {
        if (node && restoreFocus.current) {
          restoreFocus.current = false
          node.focus({ preventScroll: true })
        }
      }}
      type='button'
      title={t('edit', { label: label.toLowerCase() })}
      className={cn(
        'max-w-full touch:min-h-11 cursor-text truncate text-start align-bottom hover:underline hover:decoration-foreground-muted/50 hover:decoration-dotted hover:underline-offset-4',
        focusStyle
      )}
      onClick={() => setDraft(title)}
    >
      {title}
    </button>
  )
}
