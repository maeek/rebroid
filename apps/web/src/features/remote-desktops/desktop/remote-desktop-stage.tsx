'use client'

import { useTranslations } from 'next-intl'
import { consoleHeightStyle } from '@/shared/ui/console-player/console-height'
import { useConsoleHeight } from '@/shared/ui/console-player/console-preferences'
import { ScreenStage } from '@/shared/ui/screen-stage/screen-stage'
import { StateView } from '@/shared/ui/state-view'

export type ScreenObstacle = 'relayMissing' | 'noAccess' | 'unknownProtocol'

/** Takes the screen's place where nothing can connect, and says why. */
export const RemoteDesktopStage = ({ name, obstacle }: { name: string; obstacle: ScreenObstacle }) => {
  const t = useTranslations('remoteDesktops.page')
  const [height] = useConsoleHeight()
  return (
    <div
      role='region'
      aria-label={t('screen', { name })}
      data-slot='remote-desktop-stage'
      data-state={obstacle}
      className='relative w-full min-w-0 overflow-hidden rounded-panel border border-border/60'
      style={consoleHeightStyle(height)}
    >
      <ScreenStage
        mood='adrift'
        state={obstacle}
        emblem='desktop'
      >
        <StateView
          scope='grid'
          kind='not-applicable'
          icon={null}
          title={t(`stage.${obstacle}.title`)}
          description={t(`stage.${obstacle}.description`)}
        />
      </ScreenStage>
    </div>
  )
}
