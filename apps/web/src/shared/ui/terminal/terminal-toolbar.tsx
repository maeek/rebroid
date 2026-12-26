'use client'

import type { ReactNode } from 'react'
import { IconClipboardText, IconCopy, IconTextDecrease, IconTextIncrease } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useCoarsePointer } from '@/hooks/use-coarse-pointer'
import { useCopyAction } from '@/hooks/use-copy-action'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { toast } from '@/hooks/use-toast'
import {
  ConsoleToolbarFrame,
  IconAction,
  type ConsoleToolbarFrameProps
} from '@/shared/ui/console-player/console-toolbar-frame'
import { SessionFilesTool } from '@/shared/ui/machine-files/session-files-tool'
import { terminalFontSizes } from './terminal-font-size'
import type { SessionFiles } from '@/shared/ui/machine-files/session-files'

/** The controls of a terminal: the clipboard on the left and the size of the text on the right. */
export const TerminalToolbar = ({
  fontSize,
  onFontSize,
  selection,
  onPaste,
  files,
  badge,
  ...frame
}: ConsoleToolbarFrameProps & {
  fontSize: number
  onFontSize: (size: number) => void
  /** The text that is marked now. On a touch screen, where nothing can be marked, the text that shows. */
  selection: () => string
  onPaste: (text: string) => void
  /** The files of the computer. Null while no session is open, and left out for a terminal without any. */
  files?: { session: string; source: SessionFiles } | null
  badge?: ReactNode
}) => {
  const t = useTranslations('remoteScreen.terminal')
  const copy = useCopyAction({ success: t('copied'), failure: t('copyFailed') })
  const touch = useCoarsePointer()
  const desktop = useDesktopViewport() === true
  const { connected, fullscreen } = frame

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
      input={
        <>
          <IconAction
            label={touch ? t('copyVisible') : t('copySelection')}
            disabled={!connected}
            onClick={copySelection}
          >
            <IconCopy />
          </IconAction>
          <IconAction
            label={t('paste')}
            disabled={!connected}
            onClick={() => void paste()}
          >
            <IconClipboardText />
          </IconAction>
          {files === undefined ? null : (
            <SessionFilesTool
              key={files?.session}
              files={files && files.source}
              connected={connected}
              named={desktop && !fullscreen}
              align={fullscreen ? 'center' : 'start'}
            />
          )}
        </>
      }
      view={
        <>
          <IconAction
            label={t('smallerText')}
            disabled={fontSize <= terminalFontSizes.min}
            onClick={() => onFontSize(fontSize - 1)}
          >
            <IconTextDecrease />
          </IconAction>
          <IconAction
            label={t('largerText')}
            disabled={fontSize >= terminalFontSizes.max}
            onClick={() => onFontSize(fontSize + 1)}
          >
            <IconTextIncrease />
          </IconAction>
        </>
      }
    />
  )
}
