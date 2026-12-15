'use client'

import { useId, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import { Textarea } from '@/components/ui/textarea'

type IpRangeBulkParseResult = { ok: true; entries: string[] } | { ok: false; errors: string[] }
type BulkEditTranslator = ReturnType<typeof useTranslations<'sharedUi.ipRangeBulkEdit'>>

/**
 * Reads one entry per line. Blank lines and `#` comments are ignored and duplicates are kept once.
 * `validate` returns an error message for an entry it rejects.
 */
const parseIpRangeLines = (
  t: BulkEditTranslator,
  text: string,
  validate: (entry: string) => string | undefined,
  maxEntries?: number
): IpRangeBulkParseResult => {
  const entries: string[] = []
  const errors: string[] = []
  text.split(/\r?\n/).forEach((raw, index) => {
    const entry = raw.replace(/#.*$/, '').trim()
    if (!entry) return
    const error = validate(entry)
    if (error) errors.push(t('lineError', { line: index + 1, error }))
    else if (!entries.includes(entry)) entries.push(entry)
  })
  if (maxEntries !== undefined && entries.length > maxEntries)
    errors.push(t('tooMany', { max: maxEntries, count: entries.length }))
  return errors.length ? { ok: false, errors } : { ok: true, entries }
}

/**
 * Edits a list of IP ranges as plain text, one per line. The caller saves the whole list; a rejected save
 * keeps the dialog open with the text as typed.
 */
export const IpRangeBulkEditDialog = ({
  open,
  title,
  description,
  entries,
  placeholder = '10.20.0.0/24\n192.168.1.15/32',
  validate,
  maxEntries,
  saveLabel,
  children,
  onSave,
  onOpenChange
}: {
  open: boolean
  title: ReactNode
  description?: ReactNode
  /** The saved list the text starts from. */
  entries: readonly string[]
  placeholder?: string
  validate: (entry: string) => string | undefined
  maxEntries?: number
  saveLabel?: string
  /** Shown under the field, such as what saving replaces. */
  children?: ReactNode
  /** Returns an error message to keep the dialog open, or nothing when the list was saved. */
  onSave: (entries: string[]) => Promise<string | undefined>
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('sharedUi.ipRangeBulkEdit')
  const id = useId()
  const textRef = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [pending, setPending] = useState(false)
  const [wasOpen, setWasOpen] = useState(false)
  // Start from the saved list each time the dialog opens.
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setText(entries.join('\n'))
      setErrors([])
    }
  }

  const submit = async () => {
    if (pending) return
    const parsed = parseIpRangeLines(t, text, validate, maxEntries)
    if (!parsed.ok) {
      setErrors(parsed.errors)
      textRef.current?.focus()
      return
    }
    setPending(true)
    setErrors([])
    try {
      const error = await onSave(parsed.entries)
      if (error) setErrors([error])
      else onOpenChange(false)
    } catch {
      setErrors([t('saveFailed')])
    } finally {
      setPending(false)
    }
  }

  const lines = text.split(/\r?\n/).filter(line => line.replace(/#.*$/, '').trim()).length

  return (
    <Dialog
      modal
      disablePointerDismissal
      open={open}
      onOpenChange={(nextOpen, event) => {
        if (pending) {
          event.cancel()
          return
        }
        onOpenChange(nextOpen)
      }}
    >
      <DialogContent
        className='grid-rows-[minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 shadow-floating sm:max-w-[34rem] sm:p-0'
        initialFocus={textRef}
      >
        <div className='scrollbar-thin grid min-h-0 gap-4 overflow-y-auto overscroll-contain px-5 pt-5 pb-4 sm:px-6 sm:pt-6'>
          <DialogHeader>
            <DialogTitle className='text-xl'>{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
          <div className='grid gap-1.5'>
            <label
              htmlFor={id}
              className='text-sm leading-5 font-medium'
            >
              {t('fieldLabel')}
            </label>
            <Textarea
              ref={textRef}
              id={id}
              rows={10}
              className='min-h-48 resize-y font-mono leading-6'
              spellCheck={false}
              autoCapitalize='none'
              autoComplete='off'
              placeholder={placeholder}
              aria-invalid={errors.length ? true : undefined}
              aria-describedby={`${id}-hint`}
              disabled={pending}
              value={text}
              onChange={event => {
                setText(event.target.value)
                setErrors([])
              }}
            />
            <p
              id={`${id}-hint`}
              className='flex justify-between gap-3 text-xs leading-relaxed text-foreground-muted touch:text-sm/5'
            >
              <span>{t('hint')}</span>
              <span className='shrink-0 tabular-nums'>
                {lines}
                {maxEntries === undefined ? null : ` / ${maxEntries}`}
              </span>
            </p>
          </div>
          {children}
          {errors.length ? (
            <Notice tone='danger'>
              <ul className='grid gap-0.5'>
                {errors.slice(0, 8).map(error => (
                  <li key={error}>{error}</li>
                ))}
                {errors.length > 8 ? <li>{t('moreProblems', { count: errors.length - 8 })}</li> : null}
              </ul>
            </Notice>
          ) : null}
        </div>
        <DialogActions
          className='px-5 pt-1 pb-5 sm:px-6 sm:pb-6'
          cancelVariant='ghost'
          disabled={!open}
          pending={pending}
          pendingLabel={t('saving')}
          submitLabel={saveLabel ?? t('save')}
          onSubmit={() => void submit()}
        />
      </DialogContent>
    </Dialog>
  )
}
