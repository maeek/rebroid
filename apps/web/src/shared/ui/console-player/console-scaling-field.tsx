'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { scalingModes, type ConsoleScalingMode } from './console-session'

/** How the guest's picture takes the room the player has. */
export const ConsoleScalingField = ({
  scaling,
  onScaling,
  resizeDisabled
}: {
  scaling: ConsoleScalingMode
  onScaling: (mode: ConsoleScalingMode) => void
  /** Resize guest is unavailable: no control, or an automation holds the resolution. */
  resizeDisabled: boolean
}) => {
  const t = useTranslations('virtualMachines.console.scaling')
  return (
    <FormField
      layout='vertical'
      label={t('label')}
      description={resizeDisabled ? t('resizeUnavailable') : t(`description.${scaling}`)}
    >
      <SegmentedControl
        aria-label={t('label')}
        value={scaling}
        options={scalingModes.map(value => ({
          value,
          label: t(value),
          disabled: value === 'resize' && resizeDisabled
        }))}
        onValueChange={onScaling}
      />
    </FormField>
  )
}
