'use client'

import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { IconCode, IconFileText } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import styles from './code-editor-surface.module.css'
import type { CodeSelection } from '@/lib/monaco/focus-monaco-editor'

export type CodeEditorStatus = 'loading' | 'ready' | 'unavailable'

const subscribeToHydration = () => () => undefined

export function CodeEditorSurface({
  value,
  label,
  status,
  hostRef,
  onChange,
  focusAdvancedEditor,
  readOnly = false,
  className
}: {
  value: string
  label: string
  status: CodeEditorStatus
  hostRef: RefObject<HTMLDivElement | null>
  onChange: (value: string) => void
  focusAdvancedEditor: (selection: CodeSelection | null) => void
  readOnly?: boolean
  className?: string
}) {
  const [plainText, setPlainText] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const transferFocus = useRef<{ selection: CodeSelection | null } | null>(null)
  const statusId = useId()
  // The server can show the document before the client can save its edits.
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false
  )
  const advanced = status === 'ready' && !plainText
  const ModeIcon = advanced ? IconCode : IconFileText
  let message = 'Plain text'
  if (status === 'loading') message = 'Loading editor…'
  else if (status === 'unavailable') message = 'Advanced editor unavailable · Plain text'
  else if (advanced) message = 'Advanced editor'

  useLayoutEffect(() => {
    const transfer = transferFocus.current
    if (!transfer) return
    transferFocus.current = null
    if (advanced) focusAdvancedEditor(transfer.selection)
    else textareaRef.current?.focus()
  }, [advanced, focusAdvancedEditor])

  return (
    <div
      role='group'
      aria-label={`${label} editor`}
      className={cn(
        'grid min-w-0 grid-rows-[minmax(0,1fr)_auto] overflow-hidden rounded-control border border-surface-border/60 bg-control',
        className
      )}
    >
      <div className='relative min-h-0 min-w-0'>
        <div
          ref={hostRef}
          className={cn('absolute inset-0', !advanced && 'invisible')}
          inert={!advanced}
        />
        {!advanced ? (
          <Textarea
            ref={textareaRef}
            className='absolute inset-0 h-full min-h-0 resize-none rounded-none border-0 bg-transparent px-4 py-3 font-mono text-sm/5 shadow-none hover:bg-transparent focus-visible:ring-inset'
            value={value}
            aria-label={label}
            aria-describedby={statusId}
            autoCapitalize='off'
            autoComplete='off'
            spellCheck={false}
            readOnly={readOnly || !hydrated}
            onFocus={() => setPlainText(true)}
            onChange={event => {
              setPlainText(true)
              onChange(event.target.value)
            }}
          />
        ) : null}
      </div>
      <div className='relative flex min-h-10 items-center justify-between gap-2 border-t border-surface-border/60 bg-surface-editor px-3 text-xs text-foreground-muted'>
        {status === 'loading' ? (
          <div
            className={styles.progress}
            aria-hidden='true'
          />
        ) : null}
        <span
          id={statusId}
          role='status'
          className='flex min-w-0 items-center gap-2'
        >
          <ModeIcon
            aria-hidden='true'
            className='size-3.5 shrink-0'
          />
          {message}
        </span>
        {status === 'ready' ? (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='shrink-0 text-xs'
            onClick={() => {
              const textarea = textareaRef.current
              transferFocus.current = {
                selection: textarea
                  ? {
                      selectionStart: textarea.selectionStart,
                      selectionEnd: textarea.selectionEnd,
                      selectionDirection: textarea.selectionDirection,
                      value: textarea.value
                    }
                  : null
              }
              setPlainText(advanced)
            }}
          >
            {advanced ? 'Use plain text' : 'Use advanced editor'}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
