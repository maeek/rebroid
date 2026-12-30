'use client'

import { Radio } from '@base-ui/react/radio'
import { machineIconKeys, type MachineIconKey } from '@rebroid/core/machines/icons'
import { useTranslations } from 'next-intl'
import { RadioGroup } from '@/components/ui/radio-group'
import {
  chosenSurfaceClassName,
  controlHoverClassName,
  controlSurfaceClassName,
  focusRingClassName
} from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { MachineIconGlyph } from './machine-icon'

/** A choice of the fixed machine icons. No icon is the generic desktop icon, so it shows that tile as chosen. */
export const MachineIconPicker = ({
  value,
  onChange,
  disabled = false,
  'aria-labelledby': labelledBy
}: {
  value: MachineIconKey | null
  onChange: (icon: MachineIconKey) => void
  disabled?: boolean
  'aria-labelledby'?: string
}) => {
  const t = useTranslations('virtualMachines.icon')
  return (
    <RadioGroup
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : t('picker')}
      value={value ?? 'desktop'}
      disabled={disabled}
      onValueChange={next => onChange(next)}
      className='grid grid-cols-4 gap-2 sm:grid-cols-6'
    >
      {machineIconKeys.map(key => (
        <Radio.Root
          key={key}
          value={key}
          className={cn(
            controlSurfaceClassName,
            controlHoverClassName,
            chosenSurfaceClassName,
            'flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-control px-1 py-2 text-xs text-foreground-muted transition-colors',
            'data-[disabled]:pointer-events-none data-[disabled]:opacity-50 touch:min-h-14',
            focusRingClassName
          )}
        >
          <MachineIconGlyph
            icon={key}
            className='size-5'
          />
          <span className='max-w-full truncate'>{t(key)}</span>
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}
