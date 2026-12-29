'use client'

import { createContext, useContext, useState } from 'react'
import { useTranslations } from 'next-intl'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Skeleton } from '@/components/ui/skeleton'
import type { DataGridCellContext, DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

type AutostartResource = { hostId: string; uuid: string; name: string; autostart: boolean }

type AutostartSwitches = {
  /** Something in the list is changing, and one change runs at a time. */
  working: boolean
  /** Its host takes no changes now. */
  isAway: (hostId: string) => boolean
  /** Resolves once the change ended, whether it worked or not. */
  onChange: (resource: { hostId: string; uuid: string }, enabled: boolean) => Promise<unknown>
}

/** Keeps the columns, and with them the switches and their focus, while a change is on its way. */
export const AutostartContext = createContext<AutostartSwitches | null>(null)

const AutostartCell = <Row extends AutostartResource>({
  row: { original: resource }
}: DataGridCellContext<Row, unknown>) => {
  const t = useTranslations('virtualMachines.admin')
  const context = useContext(AutostartContext)
  const [saving, setSaving] = useState(false)
  if (!context) throw new Error('Autostart switches require their grid context.')
  const { working, isAway, onChange } = context
  return (
    <MutationSwitch
      checked={resource.autostart}
      pending={saving}
      disabled={working || isAway(resource.hostId)}
      aria-label={t('autostartOf', { name: resource.name })}
      onCheckedChange={enabled => {
        setSaving(true)
        void onChange(resource, enabled).finally(() => setSaving(false))
      }}
    />
  )
}

/** Whether a network or a storage starts with its host, as a switch that applies at once. */
export const autostartColumn = <Row extends AutostartResource>(label: string): DataGridColumnDef<Row> => ({
  id: 'autostart',
  accessorFn: resource => resource.autostart,
  header: label,
  size: 120,
  meta: {
    compactSlot: 'control',
    label,
    skeleton: { kind: 'custom', render: () => <Skeleton className='h-6 w-10 rounded-full' /> }
  },
  cell: AutostartCell
})
