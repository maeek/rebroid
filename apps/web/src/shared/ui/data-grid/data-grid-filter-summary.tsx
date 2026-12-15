import { IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { DataGridFilterEntry } from './data-grid-workspace'

export const DataGridFilterSummary = ({
  filters,
  wrap = false,
  disabled,
  onReset,
  onBeforeRemove
}: {
  wrap?: boolean
  filters: DataGridFilterEntry[]
  disabled: boolean
  onReset?: () => void
  onBeforeRemove: () => void
}) => {
  const t = useTranslations('sharedUi.dataGrid')
  return (
    <div
      data-slot='filter-summary'
      role='group'
      aria-label={t('activeFilters')}
      className={cn(
        'flex min-w-0 items-center gap-1.5',
        wrap ? 'flex-wrap' : 'scrollbar-thin gap-2 overflow-x-auto overflow-y-hidden transform-gpu'
      )}
    >
      {filters.map(filter => (
        <div
          key={filter.id}
          className='touch-control relative flex max-w-full min-w-0 shrink-0 items-center'
        >
          <button
            type='button'
            disabled={disabled}
            className='peer absolute inset-0 cursor-pointer rounded-full focus-visible:outline-none disabled:cursor-default'
            aria-label={
              wrap
                ? t('removeFilterValue', { filter: filter.label, value: filter.value })
                : t('removeFilter', { filter: filter.label })
            }
            title={filter.value}
            onClick={() => {
              onBeforeRemove()
              filter.onRemove()
            }}
          />
          <Badge
            aria-hidden
            variant='neutral'
            className={cn(
              'pointer-events-none max-w-full gap-1 rounded-full font-normal peer-enabled:peer-hover:bg-surface-band peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-inset',
              wrap && 'min-h-7 gap-1.5 border-transparent bg-surface-editor px-2.5'
            )}
          >
            <span className={cn('text-foreground-muted', wrap && 'shrink-0 border-e border-surface-border pe-1.5')}>
              {filter.label}
            </span>
            <span className='max-w-64 truncate'>{filter.value}</span>
            <IconX className='ml-1 size-3 shrink-0' />
          </Badge>
        </div>
      ))}
      {onReset && filters.length > 1 ? (
        <Button
          type='button'
          size='sm'
          variant='ghost'
          disabled={disabled}
          onClick={() => {
            onBeforeRemove()
            onReset()
          }}
        >
          {t('clearAll')}
        </Button>
      ) : null}
    </div>
  )
}
