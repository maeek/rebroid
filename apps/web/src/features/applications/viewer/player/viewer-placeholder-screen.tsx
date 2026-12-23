'use client'

import { useMemo, type ReactNode } from 'react'
import { IconLoader2, IconPlayerPlay } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Visible } from '@/components/ui/visible'
import { useApplicationFailureText } from '@/features/applications/model/application-failure'
import { ImagePullProgress } from '@/features/applications/viewer/components/image-pull-progress'
import { getViewerPlaceholder } from '@/features/applications/viewer/player/viewer-placeholder'
import { ScreenStage } from '@/shared/ui/screen-stage/screen-stage'
import { getProvisioningSteps } from './provisioning-steps'
import { ProvisioningStepsList } from './provisioning-steps-list'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { ViewerPlaceholder } from '@/features/applications/viewer/player/viewer-placeholder'

/** What a device's screen says while it shows no display. A managed device waits with the Android emblem. */
export const ViewerPlaceholderScreen = ({
  app,
  canStart,
  isStarting = false,
  onStart,
  placeholder,
  artwork,
  actions,
  role
}: {
  app?: AppDefinition
  canStart?: boolean
  isStarting?: boolean
  onStart?: () => void
  placeholder?: ViewerPlaceholder
  /** Stands above the words in place of the emblem. */
  artwork?: ReactNode
  actions?: ReactNode
  role?: 'status' | 'alert'
}) => {
  const t = useTranslations('viewer.player.placeholder')
  const failureText = useApplicationFailureText()
  const viewerPlaceholder = useMemo(
    () => placeholder ?? getViewerPlaceholder(t, app, failureText.present),
    [app, placeholder, t, failureText]
  )
  const provisioningSteps = app && !placeholder ? getProvisioningSteps(app) : null
  // The steps carry their own heading and move between themselves.
  const state = provisioningSteps ? 'steps' : viewerPlaceholder.title

  return (
    <div
      role={role}
      className='relative h-full w-full flex-1 bg-black'
    >
      <ScreenStage
        mood={isStarting ? 'tuning' : viewerPlaceholder.mood}
        state={state}
        emblem={app && !artwork ? 'android' : null}
      >
        <div className='mx-auto flex w-full max-w-sm flex-col items-center gap-5 px-6 py-4 text-center'>
          {artwork}
          {app && provisioningSteps ? (
            <ProvisioningStepsList
              app={app}
              steps={provisioningSteps}
            />
          ) : (
            <div className='flex flex-col items-center gap-3'>
              {app?.status === 'stopped' && canStart && onStart ? (
                <ViewerPlaceholderStartButton
                  appName={app.name}
                  isStarting={isStarting}
                  onStart={onStart}
                />
              ) : null}
              <ViewerPlaceholderWords
                title={viewerPlaceholder.title}
                description={viewerPlaceholder.showProgress ? undefined : viewerPlaceholder.description}
              />
            </div>
          )}
          {actions}
          <Visible when={viewerPlaceholder.showProgress && !provisioningSteps}>
            <ImagePullProgress
              statusMessage={app?.statusMessage}
              progress={app?.imagePullProgress}
              className='w-full rounded-panel border border-surface-border/60 bg-background/60 px-4 py-3 text-left backdrop-blur-xs'
            />
          </Visible>
        </div>
      </ScreenStage>
    </div>
  )
}

export const ViewerPlaceholderWords = ({ title, description }: { title: string; description?: string }) => (
  <div className='flex flex-col gap-2'>
    <h3 className='text-lg font-medium text-foreground'>{title}</h3>
    {description === undefined ? null : (
      <p className='text-sm text-foreground-muted [overflow-wrap:anywhere]'>{description}</p>
    )}
  </div>
)

const ViewerPlaceholderStartButton = ({
  appName,
  isStarting,
  onStart
}: {
  appName: string
  isStarting: boolean
  onStart: () => void
}) => {
  const t = useTranslations('viewer.player')
  return (
    <Button
      type='button'
      size='icon-md'
      className='size-12'
      disabled={isStarting}
      onClick={onStart}
      aria-label={t('start', { name: appName })}
    >
      {isStarting ? <IconLoader2 className='size-6 motion-safe:animate-spin' /> : <IconPlayerPlay className='size-6' />}
    </Button>
  )
}
