'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { RowActions } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export type DetailField = {
  label: string
  value: ReactNode
  copyValue?: string
  code?: boolean
  fullWidth?: boolean
}

/** Builds placeholder fields for a loading `DetailFields`, which shows skeletons in place of labels and values. */
export const loadingDetailFields = (count: number): DetailField[] =>
  Array.from({ length: count }, (_, index) => ({ label: `Field ${index}`, value: null }))

type DetailFieldLayout = 'grid' | 'list' | 'columns'

/**
 * One label and value of a detail list. `grid` stacks the label over the value; `list` and `columns` place them side
 * by side in the two columns of the parent `dl`, `list` as compact monospace rows and `columns` with the grid's type.
 */
export const DetailFieldRow = ({
  label,
  copyValue,
  code = false,
  fullWidth = false,
  layout = 'grid',
  loading = false,
  children
}: {
  label: string
  copyValue?: string
  code?: boolean
  fullWidth?: boolean
  layout?: DetailFieldLayout
  loading?: boolean
  children: ReactNode
}) => {
  const t = useTranslations('sharedUi.detailFields')
  return (
    <div
      data-row-actions-scope
      className={cn(
        'group/detail min-w-0',
        layout === 'grid' ? 'grid content-start gap-1' : 'col-span-2 grid grid-cols-subgrid',
        layout === 'list' && 'items-center',
        layout === 'columns' && 'items-start',
        layout === 'grid' && fullWidth && 'sm:col-span-2'
      )}
    >
      <dt
        className={cn(
          'flex min-w-0 items-center gap-1 [overflow-wrap:anywhere]',
          layout === 'list' ? 'min-h-5' : 'min-h-6 text-xs font-medium text-foreground-muted touch:text-sm/5'
        )}
      >
        {loading ? <Skeleton className='h-3 w-24' /> : <span>{label}</span>}
        {!loading && copyValue ? (
          <RowActions>
            <CopyButton
              iconOnly
              aria-label={t('copy', { label })}
              value={copyValue}
              className='size-6 text-foreground-muted [&_svg]:size-3.5'
            />
          </RowActions>
        ) : null}
      </dt>
      <dd
        className={cn(
          'min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]',
          layout === 'list' ? 'text-right text-foreground-muted' : 'text-sm leading-6 touch:text-base/6',
          code && 'font-mono'
        )}
      >
        {loading ? <Skeleton className={cn(layout === 'list' ? 'ml-auto h-3 w-12' : 'my-1 h-4 w-3/4')} /> : children}
      </dd>
    </div>
  )
}

export const DetailFields = ({
  title,
  fields,
  loading = false,
  compact = false,
  layout = 'grid'
}: {
  title?: string
  fields: DetailField[]
  loading?: boolean
  compact?: boolean
  layout?: 'grid' | 'list'
}) => {
  const t = useTranslations('sharedUi.detailFields')
  return (
    <Section
      surface='plain'
      title={title}
      headingLevel={3}
      headingSpacing='compact'
    >
      <dl
        className={cn(
          'grid min-w-0',
          layout === 'list'
            ? 'w-fit max-w-full grid-cols-[minmax(0,max-content)_minmax(0,max-content)] gap-x-4 font-mono text-xs/5 touch:text-sm/5'
            : 'gap-x-6 sm:grid-cols-2',
          compact ? 'gap-y-2' : 'gap-y-4',
          compact && layout === 'list' && 'gap-y-0.5'
        )}
      >
        {fields.map(field => (
          <DetailFieldRow
            key={field.label}
            label={field.label}
            copyValue={field.copyValue}
            code={field.code}
            fullWidth={field.fullWidth}
            layout={layout}
            loading={loading}
          >
            {field.value ?? t('notAvailable')}
          </DetailFieldRow>
        ))}
      </dl>
    </Section>
  )
}
