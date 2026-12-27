'use client'

import type { ComponentProps } from 'react'
import { IconAdjustments, IconClipboard, IconKeyboard, IconVolume, IconVolumeOff } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { ConsoleToolbarFrame, type ConsoleToolbarFrameProps } from '@/shared/ui/console-player/console-toolbar-frame'
import { StreamClipboardPanel } from './stream-clipboard-panel'
import { StreamPicturePanel } from './stream-picture-panel'
import type { ConsoleTool } from '@/shared/ui/console-player/console-tool'

/** The controls of the screen of a workspace. */
export const StreamToolbar = ({
  control,
  clipboard,
  picture,
  onKeyboard,
  ...frame
}: ConsoleToolbarFrameProps & {
  /** The stream takes input. */
  control: boolean
  /** Null while the workspace shares no clipboard. */
  clipboard: ComponentProps<typeof StreamClipboardPanel> | null
  picture: ComponentProps<typeof StreamPicturePanel>
  /** Brings up the keyboard of a phone. */
  onKeyboard: () => void
}) => {
  const { connected } = frame
  const t = useTranslations('containerScreen.toolbar')
  const desktop = useDesktopViewport() === true
  const { sound, onSound } = picture

  const tools: ConsoleTool[] = []
  if (control && !desktop)
    tools.push({
      id: 'keyboard',
      label: t('keyboard'),
      icon: <IconKeyboard />,
      quick: true,
      disabled: !connected,
      onSelect: onKeyboard
    })
  if (clipboard)
    tools.push({
      id: 'clipboard',
      label: t('clipboard'),
      icon: <IconClipboard />,
      named: true,
      quick: true,
      disabled: !connected,
      panel: () => <StreamClipboardPanel {...clipboard} />
    })
  tools.push(
    {
      id: 'sound',
      label: t(sound ? 'mute' : 'unmute'),
      icon: sound ? <IconVolume /> : <IconVolumeOff />,
      onSelect: () => onSound(!sound)
    },
    {
      id: 'picture',
      label: t('picture'),
      icon: <IconAdjustments />,
      panel: () => <StreamPicturePanel {...picture} />
    }
  )

  return (
    <ConsoleToolbarFrame
      {...frame}
      tools={tools}
      badge={control ? null : <Badge variant='neutral'>{t('viewOnly')}</Badge>}
    />
  )
}
