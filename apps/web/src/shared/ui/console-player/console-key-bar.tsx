'use client'

import type { ReactNode } from 'react'
import { IconArrowDown, IconArrowLeft, IconArrowRight, IconArrowUp } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { chordOf, extraKeys, type ChordModifier, type ConsoleChord, type KeyCap } from './console-keys'
import { KeyBar } from './key-bar'

const arrowIcons: Record<NonNullable<KeyCap['arrow']>, ReactNode> = {
  left: <IconArrowLeft aria-hidden />,
  up: <IconArrowUp aria-hidden />,
  down: <IconArrowDown aria-hidden />,
  right: <IconArrowRight aria-hidden />
}

/** Above a phone's keyboard while a person types on a console. A modifier stays down until the next key. */
export const ConsoleKeyBar = ({
  held,
  onHeld,
  onSend
}: {
  held: readonly ChordModifier[]
  onHeld: (held: readonly ChordModifier[]) => void
  onSend: (chord: ConsoleChord) => void
}) => {
  const t = useTranslations('virtualMachines.console.keys')
  const cap = (target: KeyCap) => ({
    id: target.label,
    label: target.arrow ? t(`arrow.${target.arrow}`) : target.label,
    icon: target.arrow && arrowIcons[target.arrow],
    onPress: () => {
      onSend(chordOf(held, target))
      onHeld([])
    }
  })
  const modifier = (name: ChordModifier) => ({
    id: name,
    label: t(`modifier.${name}`),
    pressed: held.includes(name),
    onPress: () => onHeld(held.includes(name) ? held.filter(other => other !== name) : [...held, name])
  })
  return (
    <KeyBar
      label={t('keyBar')}
      keys={[
        cap(extraKeys.escape),
        cap(extraKeys.tab),
        modifier('ctrl'),
        modifier('alt'),
        ...extraKeys.arrows.map(cap)
      ]}
    />
  )
}
