'use client'

import type { ReactNode } from 'react'
import { IconArrowDown, IconArrowLeft, IconArrowRight, IconArrowUp } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { terminalKeys, type TerminalKey } from './terminal-keys'

const arrowIcons: Partial<Record<TerminalKey, ReactNode>> = {
  left: <IconArrowLeft aria-hidden />,
  up: <IconArrowUp aria-hidden />,
  down: <IconArrowDown aria-hidden />,
  right: <IconArrowRight aria-hidden />
}

const Key = ({
  label,
  pressed,
  disabled,
  onPress,
  children
}: {
  label: string
  pressed?: boolean
  disabled: boolean
  onPress: () => void
  children: ReactNode
}) => (
  <Button
    type='button'
    variant='bare'
    aria-label={label}
    aria-pressed={pressed}
    disabled={disabled}
    // The terminal keeps the focus, or the phone's keyboard would close with every key.
    onMouseDown={event => event.preventDefault()}
    onClick={onPress}
    className={cn(
      'h-9 min-w-0 flex-1 rounded-control bg-terminal-control px-1 text-sm font-medium text-terminal-foreground hover:text-terminal-foreground',
      pressed && 'bg-terminal-foreground text-terminal hover:text-terminal'
    )}
  >
    {children}
  </Button>
)

/** The keys that a phone's keyboard lacks. Ctrl stays down until the next key. */
export const TerminalKeyBar = ({
  ctrl,
  disabled,
  onCtrl,
  onKey
}: {
  ctrl: boolean
  disabled: boolean
  onCtrl: (down: boolean) => void
  onKey: (key: TerminalKey) => void
}) => {
  const t = useTranslations('remoteScreen.terminal')
  const ctrlKey = (
    <Key
      key='ctrl'
      label={t('keys.ctrl')}
      pressed={ctrl}
      disabled={disabled}
      onPress={() => onCtrl(!ctrl)}
    >
      {t('keys.ctrl')}
    </Key>
  )
  return (
    <div
      role='toolbar'
      aria-label={t('keyBar')}
      className='flex shrink-0 gap-1 border-t border-terminal-border bg-terminal-bar p-1'
    >
      {terminalKeys.flatMap(key => [
        // Beside Tab, as on a keyboard.
        ...(key === 'left' ? [ctrlKey] : []),
        <Key
          key={key}
          label={t(`keys.${key}`)}
          disabled={disabled}
          onPress={() => onKey(key)}
        >
          {arrowIcons[key] ?? t(`keys.${key}`)}
        </Key>
      ])}
    </div>
  )
}
