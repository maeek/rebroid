import type { ComponentType } from 'react'
import { IconAlertTriangle, IconLoader2, IconPlayerPlay } from '@tabler/icons-react'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { useApplicationFailureText } from '@/features/applications/model/application-failure'
import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'

export type ViewerPlaceholder = {
  title: string
  description: string
  toneClassName: string
  Icon: ComponentType<{ className?: string }>
  showSpinner: boolean
  showProgress: boolean
}

type PlaceholderTranslator = ViewerTranslator<'viewer.player.placeholder'>

type PlaceholderKey = 'fallback' | 'error' | 'provisioning' | 'removing' | 'stopped'

/** Copy comes from `viewer.player.placeholder.<key>`. */
type ViewerPlaceholderRule = {
  key: PlaceholderKey
  toneClassName: string
  Icon: ViewerPlaceholder['Icon']
  showSpinner?: boolean
  showProgress?: (app: AppDefinition) => boolean
}

const fallbackPlaceholder: ViewerPlaceholderRule = {
  key: 'fallback',
  toneClassName: 'text-foreground-muted',
  Icon: IconAlertTriangle
}

const statusPlaceholders: Partial<Record<AppDefinition['status'], ViewerPlaceholderRule>> = {
  error: {
    key: 'error',
    toneClassName: 'text-danger',
    Icon: IconAlertTriangle
  },
  provisioning: {
    key: 'provisioning',
    toneClassName: 'text-primary',
    Icon: IconLoader2,
    showSpinner: true,
    showProgress: app => app.lifecycleStage === 'image_pulling'
  },
  removing: {
    key: 'removing',
    toneClassName: 'text-primary',
    Icon: IconLoader2,
    showSpinner: true
  },
  stopped: {
    key: 'stopped',
    toneClassName: 'text-foreground-muted',
    Icon: IconPlayerPlay
  }
}

const unloadedPlaceholder = (t: PlaceholderTranslator): ViewerPlaceholder => ({
  title: t('loading.title'),
  description: t('loading.description'),
  toneClassName: 'text-foreground-muted',
  Icon: IconPlayerPlay,
  showSpinner: false,
  showProgress: false
})

const getPlaceholderProgress = (app: AppDefinition, rule: ViewerPlaceholderRule) => rule.showProgress?.(app) ?? false

/** What the viewer shows instead of a live display; `t` is the `viewer.player.placeholder` translator. */
export const getViewerPlaceholder = (
  t: PlaceholderTranslator,
  app: AppDefinition | undefined,
  presentFailure: ReturnType<typeof useApplicationFailureText>['present']
): ViewerPlaceholder => {
  if (!app) {
    return unloadedPlaceholder(t)
  }

  const rule = statusPlaceholders[app.status] ?? fallbackPlaceholder
  if (app.status === 'error') {
    const failure = presentFailure(app.failure, { hasContainerCommand: Boolean(app.containerArgs?.trim()) })
    return {
      title: failure.title,
      description: failure.description,
      toneClassName: rule.toneClassName,
      Icon: rule.Icon,
      showSpinner: false,
      showProgress: false
    }
  }

  return {
    // The orchestrator's own status copy, when it sent some, is shown as received.
    title: app.statusDetail?.title ?? t(`${rule.key}.title`),
    description: app.statusDetail?.description ?? app.statusMessage ?? t(`${rule.key}.description`),
    toneClassName: rule.toneClassName,
    Icon: rule.Icon,
    showSpinner: rule.showSpinner ?? false,
    showProgress: getPlaceholderProgress(app, rule)
  }
}
