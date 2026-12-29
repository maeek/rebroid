import type { ReactNode, Ref } from 'react'
import { IconFilter, IconRestore } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'

export const DataGridFilterTrigger = ({
  label: labelProp,
  filterCount,
  docked = false,
  disabled,
  triggerRef
}: {
  label?: string
  filterCount: number
  /** In the header's search slot, which has a fill of its own. Anywhere else the button brings one. */
  docked?: boolean
  disabled: boolean
  triggerRef: Ref<HTMLButtonElement>
}) => {
  const t = useTranslations('sharedUi.dataGrid')
  const label = labelProp ?? t('filters')
  const hasActiveFilters = filterCount > 0

  return (
    <SheetTrigger
      render={
        <Button
          ref={triggerRef}
          type='button'
          aria-label={hasActiveFilters ? t('filtersCount', { label, count: filterCount }) : label}
          variant={docked ? 'ghost' : 'secondary'}
          className='px-3 data-[popup-open]:bg-accent data-[popup-open]:text-accent-foreground'
          disabled={disabled}
        />
      }
    >
      <IconFilter
        aria-hidden
        className='size-4'
      />
      {label}
      {hasActiveFilters && (
        <span
          aria-hidden
          className='min-w-5 rounded-full bg-accent px-1 text-center text-xs leading-5 tabular-nums text-accent-foreground'
        >
          {filterCount > 99 ? '99+' : filterCount}
        </span>
      )}
    </SheetTrigger>
  )
}

export const DataGridFilterSheetContent = ({
  title,
  description,
  disabled,
  hasActiveFilters,
  onResetFilters,
  onClose,
  children
}: {
  title: string
  description?: string
  disabled: boolean
  hasActiveFilters: boolean
  onResetFilters?: () => void
  onClose: () => void
  children: ReactNode
}) => {
  const t = useTranslations('sharedUi.dataGrid')
  return (
    <SheetContent className='flex w-full flex-col gap-0 p-0 sm:max-w-md'>
      <SheetHeader className='shrink-0 px-6 pt-6 pr-16 pb-4 text-left'>
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>{description ?? t('filtersApply')}</SheetDescription>
      </SheetHeader>
      <div className='scrollbar-thin min-h-0 flex-1 overflow-y-auto transform-gpu px-6 pt-2 pb-6'>
        <fieldset
          disabled={disabled}
          className='grid min-w-0 gap-5'
        >
          {children}
        </fieldset>
      </div>
      <div className='mx-6 flex shrink-0 items-center justify-between gap-3 border-t border-surface-border/50 pt-4 pb-6'>
        <Button
          type='button'
          variant='ghost'
          disabled={disabled || !hasActiveFilters || !onResetFilters}
          onClick={onResetFilters}
        >
          <IconRestore className='size-4' /> {t('resetFilters')}
        </Button>
        <Button
          type='button'
          onClick={onClose}
        >
          {t('done')}
        </Button>
      </div>
    </SheetContent>
  )
}
