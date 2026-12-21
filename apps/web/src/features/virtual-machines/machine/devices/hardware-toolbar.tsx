'use client'

import { IconPlus, IconSearch } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { deviceCategories, type DeviceCategory } from '../domain-facts'

/** Filters the hardware tables, jumps to a group and adds a device. */
export const HardwareToolbar = ({
  filter,
  counts,
  disabled,
  onFilter,
  onAdd
}: {
  filter: string
  counts: Record<DeviceCategory, number>
  disabled: boolean
  onFilter: (value: string) => void
  onAdd: () => void
}) => {
  const t = useTranslations('virtualMachines.admin.machine.hardwarePage')
  return (
    <div className='flex flex-wrap items-center gap-2'>
      <div className='relative w-full sm:w-64'>
        <IconSearch
          aria-hidden='true'
          className='pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-foreground-muted'
        />
        <Input
          type='search'
          aria-label={t('filter')}
          placeholder={t('filter')}
          value={filter}
          onChange={event => onFilter(event.target.value)}
          className='ps-9'
        />
      </div>
      <nav
        aria-label={t('jump')}
        className='flex flex-1 flex-wrap gap-1.5'
      >
        {deviceCategories
          .filter(category => counts[category] > 0)
          .map(category => (
            <a
              key={category}
              href={`#hardware-${category}`}
              className='inline-flex h-8 items-center gap-1.5 rounded-full bg-surface-band px-3 text-xs font-medium transition-colors hover:bg-control-hover focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-none'
            >
              {t(`categories.${category}`)}
              <span className='text-foreground-muted tabular-nums'>{counts[category]}</span>
            </a>
          ))}
      </nav>
      <Button
        type='button'
        variant='secondary'
        disabled={disabled}
        onClick={onAdd}
      >
        <IconPlus className='size-4' />
        {t('add')}
      </Button>
    </div>
  )
}
