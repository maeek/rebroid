import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'

const pageSize = 30

/** One kind of machine in list view, a page at a time. */
export function InventorySection<Device>({
  label,
  rows,
  requestedPage,
  onPageChange,
  withSelection,
  renderRow
}: {
  label: string
  rows: readonly Device[]
  requestedPage: string | null
  onPageChange: (page: number) => void
  /** Puts the selection bar around the heading. */
  withSelection?: (heading: ReactNode) => ReactNode
  renderRow: (device: Device) => ReactNode
}) {
  const t = useTranslations('machines')
  const total = Math.max(1, Math.ceil(rows.length / pageSize))
  const page = Math.min(total, Math.max(1, Number.parseInt(requestedPage ?? '1', 10) || 1))
  const heading = <h2 className='font-medium'>{label}</h2>
  return (
    <section
      aria-label={label}
      className='grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3'
    >
      {withSelection ? withSelection(heading) : heading}
      <ul
        aria-label={label}
        className='divide-y divide-surface-border rounded-panel border border-surface-border bg-surface-panel'
      >
        {rows.slice((page - 1) * pageSize, page * pageSize).map(renderRow)}
      </ul>
      {total > 1 && (
        <nav
          aria-label={t('pagination.label', { section: label })}
          className='flex items-center justify-end gap-3 text-sm'
        >
          <Button
            size='sm'
            variant='secondary'
            disabled={page === 1}
            onClick={() => onPageChange(page - 1)}
          >
            {t('pagination.previous')}
          </Button>
          {t('pagination.page', { page, total })}
          <Button
            size='sm'
            variant='secondary'
            disabled={page === total}
            onClick={() => onPageChange(page + 1)}
          >
            {t('pagination.next')}
          </Button>
        </nav>
      )}
    </section>
  )
}
