'use client'

import type { ReactNode } from 'react'
import { IconClipboardText, IconCopy, IconTextDecrease, IconTextIncrease } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useCoarsePointer } from '@/hooks/use-coarse-pointer'
import { useCopyAction } from '@/hooks/use-copy-action'
import { toast } from '@/hooks/use-toast'
import { ConsoleToolbarFrame, type ConsoleToolbarFrameProps } from '@/shared/ui/console-player/console-toolbar-frame'
import { terminalFontSizes } from './terminal-font-size'

/** The controls of a terminal: the clipboard and the size of the text. */
export const TerminalToolbar = ({
  fontSize,
  onFontSize,
  selection,
  onPaste,
  badge,
  ...frame
}: ConsoleToolbarFrameProps & {
  fontSize: number
  onFontSize: (size: number) => void
  /** The text that is marked now. On a touch screen, where nothing can be marked, the text that shows. */
  selection: () => string
  onPaste: (text: string) => void
  badge?: ReactNode
}) => {
  const t = useTranslations('remoteScreen.terminal')
  const copy = useCopyAction({ success: t('copied'), failure: t('copyFailed') })
  const touch = useCoarsePointer()
  const { connected } = frame

  const copySelection = () => {
    const text = selection()
    if (text) void copy(text)
    else toast({ title: t('selectFirst') })
  }
  const paste = async () => {
    try {
      // Firefox asks with a button of its own, and rejects when the person dismisses it.
      onPaste(await navigator.clipboard.readText())
    } catch {
      toast({ title: t('pasteFailed') })
    }
  }

  return (
    <ConsoleToolbarFrame
      {...frame}
      badge={badge}
      tools={[
        {
          id: 'copy',
          label: touch ? t('copyVisible') : t('copySelection'),
          icon: <IconCopy />,
          quick: true,
          disabled: !connected,
          onSelect: copySelection
        },
        {
          id: 'paste',
          label: t('paste'),
          icon: <IconClipboardText />,
          quick: true,
          disabled: !connected,
          onSelect: () => void paste()
        },
        {
          id: 'smaller',
          label: t('smallerText'),
          icon: <IconTextDecrease />,
          disabled: fontSize <= terminalFontSizes.min,
          onSelect: () => onFontSize(fontSize - 1)
        },
        {
          id: 'larger',
          label: t('largerText'),
          icon: <IconTextIncrease />,
          disabled: fontSize >= terminalFontSizes.max,
          onSelect: () => onFontSize(fontSize + 1)
        }
      ]}
    />
  )
}
