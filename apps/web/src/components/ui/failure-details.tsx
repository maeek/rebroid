'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'

/**
 * A failure's facts on demand: what the caller passes, the error code and the support reference. Hidden when
 * there is nothing to show. Opening or closing remounts the facts, so a container that sizes itself by watching
 * its children, such as a toast, sees the change and resizes; `data-swipe-ignore` keeps a toast's swipe from taking
 * the click.
 */
export function FailureDetails({
  children,
  requestId,
  code
}: {
  children?: ReactNode
  requestId?: string | null
  code?: string | null
}) {
  const t = useTranslations('ui')
  const [open, setOpen] = useState(false)
  const reference = requestId && requestId !== 'local' ? requestId : null
  if (!children && !reference && !code) return null
  return (
    <details
      data-swipe-ignore=''
      open={open}
      className='min-w-0 max-w-full text-start text-xs leading-5 text-foreground-muted [overflow-wrap:anywhere]'
    >
      <summary
        onClick={event => {
          // Toggled here, not by the browser: a toast's swipe handling can swallow the native toggle.
          event.preventDefault()
          setOpen(current => !current)
        }}
        className='w-fit cursor-pointer rounded-control hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring'
      >
        {t('failure.summary')}
      </summary>
      <div
        key={open ? 'open' : 'closed'}
        className='mt-1 grid gap-1 select-text'
      >
        {children}
        {code ? <p>{t('failure.code', { code })}</p> : null}
        {reference ? <p>{t('failure.reference', { reference })}</p> : null}
      </div>
    </details>
  )
}
