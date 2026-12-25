'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { scalingModes, type ConsoleScalingMode } from './console-session'
import { useConsoleTexts } from './console-texts'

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
  const texts = useConsoleTexts()
  const label = (mode: ConsoleScalingMode) => (mode === 'resize' && texts.resizeGuest) || t(mode)
  const description = () => {
    if (resizeDisabled) return t('resizeUnavailable')
    return (scaling === 'resize' && texts.resizeGuestDescription) || t(`description.${scaling}`)
  }
  return (
    <FormField
      layout='vertical'
      label={t('label')}
      description={description()}
    >
      <SegmentedControl
        aria-label={t('label')}
        value={scaling}
        options={scalingModes.map(value => ({
          value,
          label: label(value),
          disabled: value === 'resize' && resizeDisabled
        }))}
        onValueChange={onScaling}
      />
    </FormField>
  )
}
