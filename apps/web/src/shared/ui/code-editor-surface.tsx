'use client'

import { useId, useSyncExternalStore, type CSSProperties, type RefObject } from 'react'
import { IconAlertTriangle } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import styles from './code-editor-surface.module.css'

export type CodeEditorStatus = 'loading' | 'ready' | 'unavailable'

/** The font Monaco is created with, so the loading preview lines up with it. */
export const codeEditorFontFamily =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace'

export type CodeEditorMetrics = { fontSize: number; lineHeight: number; paddingTop: number }

const subscribeToHydration = () => () => undefined

/**
 * Hosts a Monaco editor. While Monaco loads it shows a read-only preview laid
 * out like the editor (same font, line numbers and gutter), so the switch is
 * seamless. A plain textarea appears only if Monaco fails to load.
 */
export function CodeEditorSurface({
  value,
  label,
  status,
  hostRef,
  onChange,
  onCursorOffsetChange,
  metrics,
  readOnly = false,
  className
}: {
  value: string
  label: string
  status: CodeEditorStatus
  hostRef: RefObject<HTMLDivElement | null>
  onChange: (value: string) => void
  onCursorOffsetChange?: (offset: number) => void
  metrics: CodeEditorMetrics
  readOnly?: boolean
  className?: string
}) {
  const t = useTranslations('sharedUi.codeEditor')
  const statusId = useId()
  // The server can show the document before the client can save its edits.
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false
  )
  const ready = status === 'ready'
  const style = {
    '--code-font-size': metrics.fontSize + 'px',
    '--code-line-height': metrics.lineHeight + 'px',
    '--code-padding-top': metrics.paddingTop + 'px',
    fontFamily: codeEditorFontFamily
  } as CSSProperties

  return (
    <div
      role='group'
      aria-label={`${label} editor`}
      aria-busy={status === 'loading'}
      style={style}
      className={cn(
        'grid min-w-0 grid-rows-[minmax(0,1fr)_auto] overflow-hidden rounded-control border border-surface-border/60 bg-control',
        className
      )}
    >
      <div className='relative min-h-0 min-w-0'>
        <div
          ref={hostRef}
          className={cn('absolute inset-0', !ready && 'invisible')}
          inert={!ready}
        />
        {status === 'loading' && (
          <>
            <CodePreview value={value} />
            <div
              className={styles.progress}
              aria-hidden='true'
            />
            <span
              role='status'
              className='sr-only'
            >
              {t('loading')}
            </span>
          </>
        )}
        {status === 'unavailable' && (
          <Textarea
            className='absolute inset-0 h-full min-h-0 resize-none rounded-none border-0 bg-transparent px-4 py-3 font-[inherit] text-(length:--code-font-size)/(--code-line-height) shadow-none hover:bg-transparent focus-visible:ring-inset'
            value={value}
            aria-label={label}
            aria-describedby={statusId}
            autoCapitalize='off'
            autoComplete='off'
            spellCheck={false}
            readOnly={readOnly || !hydrated}
            onChange={event => onChange(event.target.value)}
            onClick={event => onCursorOffsetChange?.(event.currentTarget.selectionStart)}
            onSelect={event => onCursorOffsetChange?.(event.currentTarget.selectionStart)}
          />
        )}
      </div>
      {status === 'unavailable' && (
        <p
          id={statusId}
          role='status'
          className='flex min-h-10 items-center gap-2 bg-surface-editor px-3 text-xs text-foreground-muted'
        >
          <IconAlertTriangle
            aria-hidden='true'
            className='size-3.5 shrink-0 text-warning'
          />
          {t('unavailable')}
        </p>
      )}
    </div>
  )
}

/** Monaco's layout at rest: right-aligned line numbers in 5ch, code 26px after them. */
function CodePreview({ value }: { value: string }) {
  return (
    <div
      aria-hidden='true'
      className='absolute inset-0 overflow-hidden pt-(--code-padding-top) text-(length:--code-font-size)/(--code-line-height) text-foreground/80 select-none'
    >
      {value.split('\n').map((line, index) => (
        <div
          // Lines have no identity beyond their position in this static preview.

          key={index}
          className='grid grid-cols-[5ch_minmax(0,1fr)] gap-x-[26px] pr-4'
        >
          <span className='text-right text-foreground-muted/70 tabular-nums'>{index + 1}</span>
          <span className='break-words whitespace-pre-wrap'>{line || ' '}</span>
        </div>
      ))}
    </div>
  )
}
