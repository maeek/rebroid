'use client'

/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to focus the scrollable code region. */

import { useState, type ReactNode } from 'react'
import { IconTextWrap } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export const CodeViewer = ({
  output,
  copyOutput = output,
  title,
  headingLevel,
  formatLabel,
  description,
  children,
  className,
  actions,
  fullHeight = false,
  loading = false
}: {
  output: string
  /** Copied instead of what shows, when some of it is covered. */
  copyOutput?: string
  title: string
  headingLevel?: 2 | 3
  formatLabel: string
  description?: ReactNode
  children?: ReactNode
  className?: string
  /** Shown before Wrap and Copy. */
  actions?: ReactNode
  /** For a page that is about this text: all of it shows and the page scrolls, not a box inside it. */
  fullHeight?: boolean
  loading?: boolean
}) => {
  const t = useTranslations('sharedUi.codeViewer')
  const [wrap, setWrap] = useState(true)

  return (
    <Section
      surface='plain'
      title={title}
      headingLevel={headingLevel}
      className={className}
      description={description}
      actions={
        <>
          {actions}
          <Button
            type='button'
            variant='ghost'
            size='sm'
            aria-pressed={wrap}
            disabled={loading}
            onClick={() => setWrap(current => !current)}
          >
            <IconTextWrap className='size-4' /> {t('wrap')}
          </Button>
          <CopyButton
            value={copyOutput}
            disabled={loading}
          />
        </>
      }
    >
      <div
        tabIndex={0}
        role='region'
        aria-label={`${title} ${formatLabel}`}
        className={cn(
          'min-w-0 overflow-auto transform-gpu rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          !fullHeight && 'max-h-[40rem]'
        )}
      >
        <pre
          className={cn(
            'm-0 font-mono text-sm leading-7 tabular-nums',
            wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre'
          )}
        >
          {loading ? (
            <span
              className='grid gap-3 py-1'
              aria-label={t('loading', { format: formatLabel })}
            >
              {Array.from({ length: 12 }, (_, index) => (
                <Skeleton
                  key={index}
                  as='span'
                  className='h-4 w-3/4'
                />
              ))}
            </span>
          ) : (
            <code>{children ?? output}</code>
          )}
        </pre>
      </div>
    </Section>
  )
}
