'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Kbd, KbdGroup, keyCapClassName } from '@/components/ui/kbd'
import { focusRingClassName } from '@/components/ui/surface'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { cn } from '@/lib/utils'
import {
  chordModifiers,
  chordOf,
  consoleSwitchKeys,
  narrowKeyRows,
  shortcuts,
  typedKeyCap,
  wideKeyRows,
  type ChordModifier,
  type ConsoleChord,
  type KeyCap
} from './console-keys'

const pressableClassName =
  'cursor-pointer select-none hover:border-control-border-strong hover:bg-control-hover motion-safe:transition-[background-color,border-color,translate] motion-safe:duration-75 active:translate-y-px active:border-b'

const CapButton = ({
  label,
  name,
  width = 1,
  pressed,
  onClick
}: {
  label: string
  /** What a screen reader says where the label is a picture. */
  name?: string
  width?: number
  /** Whether a modifier is held down. Leave it out for a key that is only tapped. */
  pressed?: boolean
  onClick: () => void
}) => (
  <button
    type='button'
    aria-label={name}
    aria-pressed={pressed}
    onClick={onClick}
    style={{ flexGrow: width, flexBasis: 0 }}
    className={cn(
      keyCapClassName,
      pressableClassName,
      focusRingClassName,
      'h-8 min-w-0 px-1 text-xs touch:h-11 touch:text-sm',
      pressed &&
        'translate-y-px border-b border-primary bg-primary text-primary-foreground hover:border-primary hover:bg-primary/90'
    )}
  >
    {label}
  </button>
)

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className='grid gap-2'>
    <h3 className='text-sm font-medium'>{title}</h3>
    {children}
  </section>
)

/**
 * Keys for the guest that the browser or the person's own system would keep: ready shortcuts, and a keyboard to press
 * any other. A modifier on it stays down until the next key, and keys typed on the real keyboard count as well.
 */
export const ConsoleSendKeysPanel = ({
  onSend,
  onShortcut
}: {
  onSend: (chord: ConsoleChord) => void
  /** A ready shortcut was sent, after which the person wants to see the screen. */
  onShortcut: () => void
}) => {
  const t = useTranslations('virtualMachines.console.keys')
  const desktop = useDesktopViewport() === true
  const [held, setHeld] = useState<readonly ChordModifier[]>([])
  const modifierNames = (modifiers: readonly ChordModifier[]) =>
    chordModifiers.filter(modifier => modifiers.includes(modifier)).map(modifier => t(`modifier.${modifier}`))

  const press = (target: KeyCap, modifiers = held) => {
    onSend(chordOf(modifiers, target))
    setHeld([])
  }
  const shortcut = (modifiers: readonly ChordModifier[], target?: KeyCap) => {
    onSend(chordOf(modifiers, target))
    onShortcut()
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Keys typed on any of its buttons count.
    <div
      role='group'
      aria-label={t('panel')}
      // A click between the keys keeps the focus here, so that typing still counts.
      tabIndex={-1}
      className='grid gap-4 outline-none'
      onKeyDown={event => {
        const cap = typedKeyCap(event.code)
        if (!cap) return
        event.preventDefault()
        const typed = { ctrl: event.ctrlKey, super: event.metaKey, alt: event.altKey, shift: event.shiftKey }
        press(
          cap,
          chordModifiers.filter(modifier => held.includes(modifier) || typed[modifier])
        )
      }}
    >
      <Group title={t('shortcuts')}>
        <div className='flex flex-wrap gap-1.5'>
          {shortcuts.map(({ modifiers, target }) => {
            const keys = [...modifierNames(modifiers), ...(target ? [target.label] : [])]
            return (
              <button
                key={keys.join('+')}
                type='button'
                aria-label={keys.join('+')}
                onClick={() => shortcut(modifiers, target)}
                className={cn(
                  'inline-flex cursor-pointer items-center rounded-control border border-surface-border/70 bg-surface-band/60 p-1.5 hover:bg-surface-band-hover touch:min-h-11 touch:px-2.5',
                  focusRingClassName
                )}
              >
                <KbdGroup keys={keys} />
              </button>
            )
          })}
        </div>
        <div className='flex flex-wrap items-center gap-1.5'>
          <span className='mr-1 inline-flex items-center gap-1.5 text-xs text-foreground-muted'>
            <KbdGroup keys={modifierNames(['ctrl', 'alt'])} />
            {'+'}
          </span>
          <div className={cn('grid flex-1 gap-1', desktop ? 'grid-cols-12' : 'grid-cols-6')}>
            {consoleSwitchKeys.map(target => (
              <button
                key={target.label}
                type='button'
                aria-label={[...modifierNames(['ctrl', 'alt']), target.label].join('+')}
                onClick={() => shortcut(['ctrl', 'alt'], target)}
                className={cn(keyCapClassName, pressableClassName, focusRingClassName, 'h-6 px-1 text-2xs touch:h-11')}
              >
                {target.label}
              </button>
            ))}
          </div>
        </div>
      </Group>
      <Group title={t('keyboard')}>
        <p
          aria-live='polite'
          className='flex min-h-5.5 flex-wrap items-center gap-1.5 text-xs text-foreground-muted'
        >
          {held.length ? (
            <>
              {modifierNames(held).map(name => (
                <span
                  key={name}
                  className='inline-flex items-center gap-1.5'
                >
                  <Kbd>{name}</Kbd>
                  {'+'}
                </span>
              ))}
              {t('nextKey')}
            </>
          ) : (
            t('hint')
          )}
        </p>
        <div
          role='group'
          aria-label={t('keyboard')}
          className='grid gap-1'
        >
          {(desktop ? wideKeyRows : narrowKeyRows).map((row, index) => (
            <div
              key={index}
              className='flex gap-1'
            >
              {row.map(cap => {
                if (typeof cap !== 'string')
                  return (
                    <CapButton
                      key={cap.label}
                      label={cap.label}
                      name={cap.arrow ? t(`arrow.${cap.arrow}`) : undefined}
                      width={cap.width}
                      onClick={() => press(cap)}
                    />
                  )
                const pressed = held.includes(cap)
                return (
                  <CapButton
                    key={cap}
                    label={t(`modifier.${cap}`)}
                    width={desktop ? 1.8 : 1}
                    pressed={pressed}
                    onClick={() =>
                      setHeld(current => (pressed ? current.filter(other => other !== cap) : [...current, cap]))
                    }
                  />
                )
              })}
            </div>
          ))}
        </div>
      </Group>
    </div>
  )
}
