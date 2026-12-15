import type { ComponentType } from 'react'
import { IconAlertTriangle, IconLoader2, IconPlayerPlay } from '@tabler/icons-react'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { useApplicationFailureText } from '@/features/applications/model/application-failure'

export type ViewerPlaceholder = {
  title: string
  description: string
  toneClassName: string
  Icon: ComponentType<{ className?: string }>
  showSpinner: boolean
  showProgress: boolean
}

type ViewerPlaceholderRule = {
  title: string
  description: string
  toneClassName: string
  Icon: ViewerPlaceholder['Icon']
  showSpinner?: boolean
  showProgress?: (app: AppDefinition) => boolean
}

const fallbackPlaceholder: ViewerPlaceholderRule = {
  title: 'Viewer unavailable',
  description: 'The live viewer is not available for this environment.',
  toneClassName: 'text-foreground-muted',
  Icon: IconAlertTriangle
}

const statusPlaceholders: Partial<Record<AppDefinition['status'], ViewerPlaceholderRule>> = {
  error: {
    title: 'App failed to start',
    description: 'Rebroid reported an error while preparing the viewer.',
    toneClassName: 'text-danger',
    Icon: IconAlertTriangle
  },
  provisioning: {
    title: 'Preparing app',
    description: 'Preparing the Android environment and viewer connection.',
    toneClassName: 'text-primary',
    Icon: IconLoader2,
    showSpinner: true,
    showProgress: app => app.lifecycleStage === 'image_pulling'
  },
  removing: {
    title: 'Removing app',
    description: 'The display closes while the app is being removed.',
    toneClassName: 'text-primary',
    Icon: IconLoader2,
    showSpinner: true
  },
  stopped: {
    title: 'App is stopped',
    description: 'The live display is available once the app is running.',
    toneClassName: 'text-foreground-muted',
    Icon: IconPlayerPlay
  }
}

const unloadedPlaceholder: ViewerPlaceholder = {
  title: 'Loading app',
  description: 'App details are still loading.',
  toneClassName: 'text-foreground-muted',
  Icon: IconPlayerPlay,
  showSpinner: false,
  showProgress: false
}

const getPlaceholderTitle = (app: AppDefinition, rule: ViewerPlaceholderRule) => app.statusDetail?.title ?? rule.title

const getPlaceholderDescription = (app: AppDefinition, rule: ViewerPlaceholderRule) =>
  app.statusDetail?.description ?? app.statusMessage ?? rule.description

const getPlaceholderProgress = (app: AppDefinition, rule: ViewerPlaceholderRule) => rule.showProgress?.(app) ?? false

export const getViewerPlaceholder = (
  app: AppDefinition | undefined,
  presentFailure: ReturnType<typeof useApplicationFailureText>['present']
): ViewerPlaceholder => {
  if (!app) {
    return unloadedPlaceholder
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
    title: getPlaceholderTitle(app, rule),
    description: getPlaceholderDescription(app, rule),
    toneClassName: rule.toneClassName,
    Icon: rule.Icon,
    showSpinner: rule.showSpinner ?? false,
    showProgress: getPlaceholderProgress(app, rule)
  }
}
