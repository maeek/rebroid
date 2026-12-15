'use client'
/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to scroll the expanded code. */

import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { cn } from '@/lib/utils'

/**
 * Long code such as a container command. Collapsed it shows the first lines and fades out; expanded
 * it grows to a fixed height and scrolls, so one value never pushes the rest of the page away.
 */
export const CappedCodeBlock = ({ label, value, meta }: { label: string; value: string; meta?: string }) => {
  const t = useTranslations('platformDetails.codeBlock')
  const code = useRef<HTMLPreElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)

  useLayoutEffect(() => {
    const element = code.current
    if (!element || expanded) return
    const measure = () => setOverflows(element.scrollHeight > element.clientHeight + 1)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [expanded, value])

  return (
    <div className='grid min-w-0 gap-1'>
      <div className='flex min-h-6 min-w-0 items-center justify-between gap-2'>
        <span className='text-xs font-medium text-foreground-muted touch:text-sm/5'>
          {label}
          {meta ? <span className='font-normal'>{` · ${meta}`}</span> : null}
        </span>
        <span className='flex shrink-0 items-center gap-1'>
          {overflows || expanded ? (
            <button
              type='button'
              aria-expanded={expanded}
              className='touch-control rounded-control px-2 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              onClick={() => setExpanded(open => !open)}
            >
              {expanded ? t('showLess') : t('showAll')}
            </button>
          ) : null}
          <CopyButton
            iconOnly
            size='icon-sm'
            aria-label={t('copy', { label })}
            value={value}
          />
        </span>
      </div>
      <div className='relative min-w-0'>
        <pre
          ref={code}
          tabIndex={expanded ? 0 : undefined}
          className={cn(
            'min-w-0 whitespace-pre-wrap rounded-control bg-surface-band/60 px-3 py-2 font-mono text-xs/5 [overflow-wrap:anywhere] touch:text-sm/5',
            expanded ? 'max-h-[25rem] overflow-y-auto' : 'max-h-[calc(5*1.25rem+1rem)] overflow-hidden'
          )}
        >
          {value}
        </pre>
        {overflows && !expanded ? (
          <span
            aria-hidden
            className='pointer-events-none absolute inset-x-0 bottom-0 h-10 rounded-b-control bg-linear-to-t from-surface-panel to-transparent'
          />
        ) : null}
      </div>
    </div>
  )
}
