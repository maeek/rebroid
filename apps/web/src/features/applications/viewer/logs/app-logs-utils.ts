import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

export type LogSource = 'orchestrator' | 'container' | 'adb'

export const isSourceUnavailableForApp = (app: AppDefinition | undefined, source: LogSource) => {
  if (!app) {
    return true
  }

  if (source === 'orchestrator') {
    return false
  }

  if (source === 'adb') {
    return !app.running
  }

  return !app.containerId || app.status === 'removed'
}

export const unavailableSourceMessage = (
  t: ViewerTranslator<'viewer.logs'>,
  app: AppDefinition | undefined,
  source: LogSource
) => {
  if (!app) {
    return t('unavailable.noApp')
  }

  if (source === 'adb') {
    return t('unavailable.adb')
  }

  if (source === 'container') {
    return t('unavailable.container')
  }

  return t('unavailable.orchestrator')
}
