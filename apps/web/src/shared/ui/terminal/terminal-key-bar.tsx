'use client'

import type { ReactNode } from 'react'
import { IconArrowDown, IconArrowLeft, IconArrowRight, IconArrowUp } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { KeyBar } from '@/shared/ui/console-player/key-bar'
import { terminalKeys, type TerminalKey } from './terminal-keys'

const arrowIcons: Partial<Record<TerminalKey, ReactNode>> = {
  left: <IconArrowLeft aria-hidden />,
  up: <IconArrowUp aria-hidden />,
  down: <IconArrowDown aria-hidden />,
  right: <IconArrowRight aria-hidden />
}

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
  const ctrlKey = { id: 'ctrl', label: t('keys.ctrl'), pressed: ctrl, onPress: () => onCtrl(!ctrl) }
  return (
    <KeyBar
      label={t('keyBar')}
      disabled={disabled}
      keys={terminalKeys.flatMap(key => [
        // Beside Tab, as on a keyboard.
        ...(key === 'left' ? [ctrlKey] : []),
        { id: key, label: t(`keys.${key}`), icon: arrowIcons[key], onPress: () => onKey(key) }
      ])}
    />
  )
}
