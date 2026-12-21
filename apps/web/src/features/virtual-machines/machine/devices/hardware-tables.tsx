'use client'

import type { ReactNode } from 'react'
import { IconArrowBackUp } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { StatusDot, type StatusDotTone } from '@/components/ui/status-dot'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { DetailTableSection } from '../../admin/detail-table-section'
import type { DeviceCategory } from '../domain-facts'

/** One row of a hardware table: an editable device of the definition, or one read from the XML. */
export type HardwareRow = {
  id: string
  category: DeviceCategory
  name: string
  mono?: boolean
  type: string | null
  address: string | null
  detail: string | null
  href?: string
  removed?: boolean
  modified?: boolean
  added?: boolean
  invalid?: boolean
  /** Set for devices the editor changes; read-only rows have none. */
  editable?: boolean
}

const RowStatus = ({ row }: { row: HardwareRow }) => {
  const t = useTranslations('virtualMachines.machine.devices')
  let status: { tone: StatusDotTone; label: string } | null = null
  if (row.invalid) status = { tone: 'danger', label: t('list.invalid') }
  else if (row.removed) status = { tone: 'neutral', label: t('list.removed') }
  else if (row.added) status = { tone: 'info', label: t('list.added') }
  else if (row.modified) status = { tone: 'warning', label: t('list.modified') }
  if (!status) return null
  return (
    <span className='inline-flex shrink-0 items-center gap-1.5 text-xs font-normal text-foreground-muted'>
      <StatusDot
        tone={status.tone}
        size='sm'
      />
      {status.label}
    </span>
  )
}

/** One group of devices as its own table under its heading: never inside a panel. */
export const HardwareTable = ({
  category,
  rows,
  disabled,
  actions,
  onOpen,
  onRestore
}: {
  category: DeviceCategory
  rows: readonly HardwareRow[]
  disabled: boolean
  actions?: ReactNode
  onOpen: (id: string) => void
  onRestore: (id: string) => void
}) => {
  const t = useTranslations('virtualMachines.admin.machine.hardwarePage')
  const tDevices = useTranslations('virtualMachines.machine.devices')
  return (
    <div
      id={`hardware-${category}`}
      className='scroll-mt-4'
    >
      <DetailTableSection
        title={t(`categories.${category}`)}
        count={rows.length}
        actions={actions}
      >
        <Table className='table-fixed'>
          <TableHeader>
            <TableRow className='hover:bg-transparent'>
              <TableHead className='w-[22%] px-4'>{t('device')}</TableHead>
              <TableHead className='w-[18%] px-4'>{t('type')}</TableHead>
              <TableHead className='w-[20%] px-4'>{t('address')}</TableHead>
              <TableHead className='px-4'>{t('detail')}</TableHead>
              <TableHead className='w-28 px-4'>
                <span className='sr-only'>{tDevices('list.actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(row => {
              const struck = row.removed ? 'line-through opacity-60' : undefined
              return (
                <TableRow
                  key={row.id}
                  className={cn(row.editable && !row.removed && 'cursor-pointer')}
                  onClick={row.editable && !row.removed && !disabled ? () => onOpen(row.id) : undefined}
                >
                  <TableCell className='px-4 py-3'>
                    <span className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5'>
                      {row.editable && !row.removed ? (
                        <button
                          type='button'
                          disabled={disabled}
                          onClick={event => {
                            event.stopPropagation()
                            onOpen(row.id)
                          }}
                          className={cn(
                            'min-w-0 truncate text-left font-medium underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none',
                            row.mono && 'font-mono'
                          )}
                        >
                          {row.name}
                        </button>
                      ) : (
                        <span className={cn('min-w-0 truncate font-medium', row.mono && 'font-mono', struck)}>
                          {row.name}
                        </span>
                      )}
                      <RowStatus row={row} />
                    </span>
                  </TableCell>
                  <TableCell className={cn('truncate px-4 py-3', struck)}>{row.type ?? '—'}</TableCell>
                  <TableCell className={cn('truncate px-4 py-3 font-mono text-xs text-foreground-muted', struck)}>
                    {row.address ?? '—'}
                  </TableCell>
                  <TableCell className={cn('truncate px-4 py-3 font-mono text-xs', struck)}>
                    {row.href && !row.removed ? (
                      <Link
                        href={row.href}
                        onClick={event => event.stopPropagation()}
                        className='underline-offset-2 hover:underline focus-visible:underline'
                      >
                        {row.detail}
                      </Link>
                    ) : (
                      (row.detail ?? '—')
                    )}
                  </TableCell>
                  <TableCell className='px-4 py-2 text-right'>
                    {row.removed ? (
                      <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        disabled={disabled}
                        onClick={event => {
                          event.stopPropagation()
                          onRestore(row.id)
                        }}
                      >
                        <IconArrowBackUp className='size-4' />
                        {tDevices('list.undo')}
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </DetailTableSection>
    </div>
  )
}
