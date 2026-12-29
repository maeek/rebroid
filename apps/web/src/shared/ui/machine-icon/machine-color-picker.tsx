'use client'

import { useId } from 'react'
import {
  isMachineColorKey,
  machineColorKeys,
  machineColorOf,
  type MachineColorKey
} from '@rebroid/core/machines/colors'
import { useTranslations } from 'next-intl'
import { RadioGroup } from '@/components/ui/radio-group'
import { ColorSwatch, colorSwatchesClassName } from '@/shared/ui/color-swatch'
import { machineColors } from './machine-color'

/** The radio value of no chosen colour, which is null everywhere else. */
const automatic = 'automatic'

type MachineColorPickerProps = {
  /** The name as it is typed now, which decides the automatic colour. */
  name: string
  value: string | null | undefined
  onChange: (color: MachineColorKey | null) => void
  disabled?: boolean
  /** Off where every thing has a colour of its own, such as an agent. */
  hasAutomatic?: boolean
}

/** Chooses the colour of a machine's icon: that of its first letter, or one of a fixed set. */
export const MachineColorPicker = ({
  name,
  value,
  onChange,
  disabled = false,
  hasAutomatic = true,
  id,
  'aria-labelledby': labelledBy,
  'aria-describedby': describedBy
}: MachineColorPickerProps & {
  id?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
}) => {
  const t = useTranslations('sharedUi.machineColor')
  const ofName = machineColors({ name })
  const [letter = 'A'] = name.trim()
  return (
    <RadioGroup
      id={id}
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : t('label')}
      aria-describedby={describedBy}
      value={machineColorOf(value) ?? automatic}
      disabled={disabled}
      onValueChange={next => onChange(isMachineColorKey(next) ? next : null)}
      className={colorSwatchesClassName}
    >
      {hasAutomatic ? (
        <ColorSwatch
          value={automatic}
          label={t('automatic')}
          background={ofName?.background}
          ink={ofName?.ink}
          className={ofName ? 'border-current/60' : 'border-control-edge bg-surface-band text-foreground-muted'}
        >
          <span
            aria-hidden
            className='text-xs font-medium touch:text-base'
          >
            {letter.toLocaleUpperCase()}
          </span>
        </ColorSwatch>
      ) : null}
      {machineColorKeys.map(key => {
        const colors = machineColors({ color: key })
        return (
          <ColorSwatch
            key={key}
            value={key}
            label={t(`colors.${key}`)}
            background={colors?.background}
            ink={colors?.ink}
            className='border-current/60'
          />
        )
      })}
    </RadioGroup>
  )
}

/** The picker with its label and what Automatic means, for a form that stacks its fields. */
export const MachineColorField = (props: MachineColorPickerProps) => {
  const t = useTranslations('sharedUi.machineColor')
  const id = useId()
  return (
    <div className='grid gap-2'>
      <span
        id={`${id}-label`}
        className='text-sm leading-5 font-medium touch:text-base/6'
      >
        {t('label')}
      </span>
      <MachineColorPicker
        {...props}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
      />
      <p
        id={`${id}-hint`}
        className='text-xs leading-4 text-foreground-muted touch:text-sm/5'
      >
        {t('hint')}
      </p>
    </div>
  )
}
