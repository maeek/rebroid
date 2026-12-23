import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { useApplicationFailureText } from '@/features/applications/model/application-failure'
import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'
import type { SignalMood } from '@/shared/ui/screen-stage/signal-mood'

export type ViewerPlaceholder = {
  title: string
  description: string
  mood: SignalMood
  showProgress: boolean
}

type PlaceholderTranslator = ViewerTranslator<'viewer.player.placeholder'>

type PlaceholderKey = 'fallback' | 'error' | 'provisioning' | 'removing' | 'stopped'

/** Copy comes from `viewer.player.placeholder.<key>`. */
type ViewerPlaceholderRule = {
  key: PlaceholderKey
  mood: SignalMood
  showProgress?: (app: AppDefinition) => boolean
}

const fallbackPlaceholder: ViewerPlaceholderRule = {
  key: 'fallback',
  mood: 'adrift'
}

const statusPlaceholders: Partial<Record<AppDefinition['status'], ViewerPlaceholderRule>> = {
  error: {
    key: 'error',
    mood: 'lost'
  },
  provisioning: {
    key: 'provisioning',
    mood: 'tuning',
    showProgress: app => app.lifecycleStage === 'image_pulling'
  },
  removing: {
    key: 'removing',
    mood: 'tuning'
  },
  stopped: {
    key: 'stopped',
    mood: 'asleep'
  }
}

const unloadedPlaceholder = (t: PlaceholderTranslator): ViewerPlaceholder => ({
  title: t('loading.title'),
  description: t('loading.description'),
  mood: 'tuning',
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
      mood: rule.mood,
      showProgress: false
    }
  }

  return {
    // The orchestrator's own status copy, when it sent some, is shown as received.
    title: app.statusDetail?.title ?? t(`${rule.key}.title`),
    description: app.statusDetail?.description ?? app.statusMessage ?? t(`${rule.key}.description`),
    mood: rule.mood,
    showProgress: getPlaceholderProgress(app, rule)
  }
}
