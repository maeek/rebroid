'use client'

import type { ComponentProps } from 'react'
import { useTranslations } from 'next-intl'
import { usePlayerLayout } from '@/shared/ui/console-player/use-player-layout'
import { ScreenStage } from '@/shared/ui/screen-stage/screen-stage'
import { StateView } from '@/shared/ui/state-view'
import { PullProgress } from './pull-progress'
import { stageMoods, type StageView } from './stage-view'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

const starts = ['start', 'startClean'] as const
type StartAction = (typeof starts)[number]

type Words = Pick<ComponentProps<typeof StateView>, 'kind' | 'title' | 'description'>

/** Takes the screen's place while the workspace does not run or its screen is not for this account. */
export const WorkspaceStage = ({
  name,
  view,
  pull,
  keepsFiles,
  reason,
  onStart,
  starting
}: {
  name: string
  view: Exclude<StageView, 'screen'>
  pull: ContainerWorkspace['pull']
  /** Whether its files are still there after a stop. */
  keepsFiles: boolean
  /** What the orchestrator or the refused start said, in the active language. */
  reason: string | null
  /** Left out while it cannot be started, or not by this account. */
  onStart?: (action: StartAction) => void
  /** The start that was just asked for. */
  starting: StartAction | null
}) => {
  const t = useTranslations('containerWorkspaces')
  const { rootClassName, screenClassName } = usePlayerLayout({ mini: false, fullscreen: false })

  const files = keepsFiles ? 'filesKept' : 'filesDeleted'
  const words = (): Words => {
    switch (view) {
      case 'downloading':
        return { kind: 'loading', title: t('pull.title'), description: t('pull.description') }
      case 'failed':
        return { kind: 'error', title: t('page.changeFailed'), description: reason }
      case 'limitReached':
        return { kind: 'error', title: t('page.stage.limitReached'), description: reason }
      case 'firewallNeeded':
      case 'stoppedByItself':
      case 'unknown':
      case 'serverAway':
        return {
          kind: 'unavailable',
          title: t(`page.stage.${view}.title`),
          description: t(`page.stage.${view}.description`)
        }
      case 'stopping':
        return {
          kind: 'loading',
          title: t('page.stage.stopping.title'),
          description: t(`page.stage.stopping.${files}`)
        }
      case 'stopped':
        return {
          kind: 'not-applicable',
          title: t('page.stage.stopped.title'),
          description: t(`page.stage.stopped.${files}`)
        }
      case 'starting':
      case 'removing':
        return {
          kind: 'loading',
          title: t(`page.stage.${view}.title`),
          description: t(`page.stage.${view}.description`)
        }
      default:
        return {
          kind: 'not-applicable',
          title: t(`page.stage.${view}.title`),
          description: t(`page.stage.${view}.description`)
        }
    }
  }
  return (
    <div
      role='region'
      aria-label={t('page.screen', { name })}
      data-slot='workspace-stage'
      data-state={view}
      className={rootClassName}
    >
      <div className={screenClassName}>
        <ScreenStage
          mood={stageMoods[view]}
          state={view}
          emblem='docker'
        >
          <StateView
            {...words()}
            scope='grid'
            icon={null}
            detail={view === 'downloading' && pull ? <PullProgress pull={pull} /> : undefined}
            actions={
              onStart
                ? starts
                    .filter(action => action === 'start' || keepsFiles)
                    .map(action => ({
                      label: t(`actions.${action}`),
                      variant: action === 'start' ? 'secondary' : 'ghost',
                      onClick: () => {
                        if (starting === null) onStart(action)
                      },
                      pending: starting === action,
                      pendingLabel: t('actions.starting')
                    }))
                : undefined
            }
          />
        </ScreenStage>
      </div>
    </div>
  )
}
