'use client'

import { useTranslations } from 'next-intl'
import { ChoiceList } from './choice-list'
import { PanelSection } from './console-panel'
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
  const description = (mode: ConsoleScalingMode) => {
    if (mode !== 'resize') return t(`description.${mode}`)
    return resizeDisabled ? t('resizeUnavailable') : (texts.resizeGuestDescription ?? t('description.resize'))
  }
  return (
    <PanelSection title={t('label')}>
      <ChoiceList
        label={t('label')}
        value={scaling}
        options={scalingModes.map(value => ({
          value,
          label: label(value),
          description: description(value),
          disabled: value === 'resize' && resizeDisabled
        }))}
        onValueChange={onScaling}
      />
    </PanelSection>
  )
}
