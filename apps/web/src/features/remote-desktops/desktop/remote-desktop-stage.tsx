'use client'

import { useTranslations } from 'next-intl'
import { usePlayerLayout } from '@/shared/ui/console-player/use-player-layout'
import { ScreenStage } from '@/shared/ui/screen-stage/screen-stage'
import { StateView } from '@/shared/ui/state-view'

export type ScreenObstacle = 'noAccess' | 'unknownProtocol' | 'notConnectable'

/** Takes the screen's place where nothing can connect, and says why. */
export const RemoteDesktopStage = ({
  name,
  obstacle,
  reason
}: {
  name: string
  obstacle: ScreenObstacle
  /** Why it is not connectable. */
  reason?: string | undefined
}) => {
  const t = useTranslations('remoteDesktops.page')
  const { rootClassName, screenClassName } = usePlayerLayout({ mini: false, fullscreen: false })
  return (
    <div
      role='region'
      aria-label={t('screen', { name })}
      data-slot='remote-desktop-stage'
      data-state={obstacle}
      className={rootClassName}
    >
      <div className={screenClassName}>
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
            description={obstacle === 'notConnectable' ? reason : t(`stage.${obstacle}.description`)}
          />
        </ScreenStage>
      </div>
    </div>
  )
}
