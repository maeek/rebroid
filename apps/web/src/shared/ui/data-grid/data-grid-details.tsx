'use client'

import { useEffect, useEffectEvent, useRef, type MouseEvent, type ReactNode } from 'react'
import { IconArrowUpRight, IconDotsVertical, IconX } from '@tabler/icons-react'
import { flexRender, type RowData } from '@tanstack/react-table'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { cn } from '@/lib/utils'
import { useSidePanel } from '@/shared/ui/side-panel'
import { openContextMenuFromButton } from './data-grid-columns'
import { DataGridDetailsResize } from './data-grid-details-resize'
import styles from './data-grid-details.module.css'
import { getColumnLabel, getCompactSlot } from './data-grid-slots'
import type { DataGridRow } from './data-grid-features'
import type { GridDetailsState } from './use-grid-details'
import type { Route } from 'next'

/** Shows a row beside its list on a large screen, instead of opening its page or a drawer over the list. */
export type DataGridRowDetails<TData extends RowData> = {
  /** From `useGridDetails`. Undefined where there is no room for the panel. */
  state: GridDetailsState | undefined
  getLabel: (row: TData) => string
  /** The page of the row, for a list whose rows have one. */
  getHref?: (row: TData) => Route
  /** The actions in the panel, where they are not those of the row in the list. */
  menu?: (row: TData) => ReactNode
  /** What the columns do not say, below the facts that they do. */
  render?: (row: TData) => ReactNode
}

/** A titled part of the panel, below the facts. */
export const DataGridDetailsSection = ({ title, children }: { title: string; children: ReactNode }) => (
  <section
    aria-label={title}
    className='grid min-w-0 gap-2'
  >
    <h3 className='text-sm font-medium'>{title}</h3>
    {children}
  </section>
)

/** Facts below each other, the name before the value. */
export const DataGridDetailsFacts = ({ children }: { children: ReactNode }) => (
  <dl className={cn('grid min-w-0 gap-y-1', styles.full)}>{children}</dl>
)

export const DataGridDetailsFact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className={cn('grid min-w-0 grid-cols-[8rem_minmax(0,1fr)] items-baseline gap-x-4 py-1', styles.fact)}>
    <dt className='text-sm text-foreground-muted'>{label}</dt>
    <dd className='min-w-0 text-sm [overflow-wrap:anywhere]'>{children}</dd>
  </div>
)

/** The menu of the row, opened the same way as in the list. */
const DetailsMenu = ({ children }: { children: ReactNode }) => {
  const t = useTranslations('sharedUi.dataGrid')
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <span className='inline-flex'>
          <RowActionButton
            label={t('openRowActions')}
            onClick={(event: MouseEvent<HTMLButtonElement>) => openContextMenuFromButton(event)}
          >
            <IconDotsVertical className='size-4' />
          </RowActionButton>
        </span>
      </ContextMenuTrigger>
      <ContextMenuContent>{children}</ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * The details of one row at the right edge of the screen, in the place of the shortcuts, while the list stays in use. What the columns say comes
 * first, those that a person hid included, so the panel is there at once.
 */
export const DataGridDetails = <TData extends RowData>({
  row,
  details,
  quickAction,
  menu,
  onClose
}: {
  row: DataGridRow<TData>
  details: DataGridRowDetails<TData> & { state: GridDetailsState }
  quickAction?: ReactNode
  menu?: ReactNode
  onClose: () => void
}) => {
  'use no memo'

  const t = useTranslations('sharedUi.dataGrid')
  const panelRef = useRef<HTMLElement>(null)
  const { focusPanelRef } = details.state
  const item = row.original
  const label = details.getLabel(item)
  const cells = row.getAllCells()
  const title = cells.find(cell => getCompactSlot(cell.column.columnDef.meta) === 'title')
  const href = details.getHref?.(item)
  const actions = (
    <>
      {quickAction}
      {menu ? <DetailsMenu>{menu}</DetailsMenu> : null}
    </>
  )
  const facts = cells.filter(cell => cell !== title && getColumnLabel(cell.column.columnDef))

  useSidePanel(onClose)

  useEffect(() => {
    if (!focusPanelRef.current) return
    focusPanelRef.current = false
    panelRef.current?.focus({ preventScroll: true })
  }, [focusPanelRef, row.id])

  // Escape closes the panel from inside it and from nowhere in particular. A dialog, a menu or a field keeps its own.
  const closeOnEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    if (event.target !== document.body && !panelRef.current?.contains(event.target as Node)) return
    event.preventDefault()
    onClose()
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => closeOnEscape(event)
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  return createPortal(
    <aside
      ref={panelRef}
      data-slot='data-grid-details'
      aria-label={t('details.label', { name: label })}
      tabIndex={-1}
      className='fixed inset-y-2 right-2 z-30 flex w-(--grid-details-width) flex-col rounded-panel bg-surface-navigation text-foreground transition-opacity duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring starting:opacity-0 motion-reduce:transition-none'
    >
      <DataGridDetailsResize panelRef={panelRef} />
      <div className='flex items-start gap-1 p-4 pb-3'>
        <div className={cn('me-2 min-w-0 flex-1 text-base', styles.full)}>
          {title ? flexRender(title.column.columnDef.cell, title.getContext()) : label}
        </div>
        {href ? null : actions}
        <RowActionButton
          label={t('details.close')}
          onClick={onClose}
        >
          <IconX className='size-4' />
        </RowActionButton>
      </div>
      {href ? (
        <div className='flex items-center gap-1 px-4 pb-3'>
          <Button
            asChild
            variant='secondary'
            className='me-auto'
          >
            <Link href={href}>
              {t('details.openPage')}
              <IconArrowUpRight className='size-4' />
            </Link>
          </Button>
          {actions}
        </div>
      ) : null}
      <div
        key={row.id}
        className='scrollbar-thin grid min-h-0 flex-1 content-start gap-6 overflow-y-auto overscroll-contain px-4 pt-1 pb-6'
      >
        <DataGridDetailsFacts>
          {facts.map(cell => (
            <DataGridDetailsFact
              key={cell.id}
              label={getColumnLabel(cell.column.columnDef) ?? ''}
            >
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </DataGridDetailsFact>
          ))}
        </DataGridDetailsFacts>
        {details.render?.(item)}
      </div>
    </aside>,
    document.body
  )
}
