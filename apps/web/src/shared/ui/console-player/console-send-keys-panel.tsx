'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  altTab,
  chordModifiers,
  chordTargets,
  ctrlAltDelete,
  ctrlAltFunction,
  customChord,
  functionKeyNumbers,
  printScreen,
  superChord,
  type ChordModifier,
  type ConsoleChord
} from './console-keys'

/** The preset chords and a builder for a custom one. */
export const ConsoleSendKeysPanel = ({ onSend }: { onSend: (chord: ConsoleChord) => void }) => {
  const t = useTranslations('virtualMachines.console.keys')
  const [modifiers, setModifiers] = useState<ChordModifier[]>(['ctrl'])
  const [target, setTarget] = useState('c')
  const chord = customChord(modifiers, target)

  const preset = (label: string, keys: ConsoleChord) => (
    <Button
      key={label}
      type='button'
      variant='outline'
      size='sm'
      onClick={() => onSend(keys)}
    >
      {label}
    </Button>
  )

  return (
    <div className='grid gap-4'>
      <div className='flex flex-wrap gap-2'>
        {preset(t('ctrlAltDel'), ctrlAltDelete)}
        {preset(t('altTab'), altTab)}
        {preset(t('super'), superChord)}
        {preset(t('printScreen'), printScreen)}
      </div>
      <div className='flex flex-wrap gap-2'>
        {functionKeyNumbers.map(number => preset(t('ctrlAltF', { number: String(number) }), ctrlAltFunction(number)))}
      </div>
      <fieldset className='grid gap-2'>
        <legend className='mb-1 text-sm font-medium'>{t('custom')}</legend>
        <div className='flex flex-wrap items-center gap-2'>
          {chordModifiers.map(modifier => {
            const pressed = modifiers.includes(modifier)
            return (
              <Button
                key={modifier}
                type='button'
                size='sm'
                variant={pressed ? 'primary' : 'outline'}
                aria-pressed={pressed}
                onClick={() =>
                  setModifiers(current => (pressed ? current.filter(m => m !== modifier) : [...current, modifier]))
                }
              >
                {t(`modifier.${modifier}`)}
              </Button>
            )
          })}
          <label className='flex items-center gap-2 text-sm'>
            {t('key')}
            <select
              value={target}
              onChange={event => setTarget(event.target.value)}
              className='h-8 rounded-control border border-control-border bg-control px-2 text-sm'
            >
              {chordTargets.map(({ id, label }) => (
                <option
                  key={id}
                  value={id}
                >
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div>
          <Button
            type='button'
            size='sm'
            disabled={!chord}
            onClick={() => chord && onSend(chord)}
          >
            {t('sendChord')}
          </Button>
        </div>
      </fieldset>
    </div>
  )
}
