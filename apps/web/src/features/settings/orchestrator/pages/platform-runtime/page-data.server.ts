import { unstable_rethrow } from 'next/navigation'
import { listVisibleApplications } from '@/server/orchestrator/applications/application-list-query'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { listPlatformImagesAction } from '@/server/orchestrator/platform/image-actions'
import { getOrchestratorSettingsAction } from '@/server/orchestrator/settings/actions'
import { streamed } from '@/server/streamed'
import { getWebSettings } from '@/server/web-settings/store'
import { joinUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

const loadAppliedRenderingSettings = async () => {
  try {
    const applications = await listVisibleApplications()
    return applications.flatMap(({ runtime }) =>
      runtime.kind === 'redroid' && runtime.containerId ? [runtime.appliedRendering ?? null] : []
    )
  } catch (error) {
    unstable_rethrow(error)
    return null
  }
}

export const getPlatformRuntimePageData = async () => {
  try {
    const [webSettings, runtimeSettings, images, appliedRenderingSettings] = await Promise.all([
      getWebSettings(),
      getOrchestratorSettingsAction(),
      streamed(readOrchestratorPage(listPlatformImagesAction)),
      streamed(loadAppliedRenderingSettings())
    ])
    return {
      images,
      appliedRenderingSettings,
      initialSettings: joinUiSettings(webSettings, runtimeSettings)
    }
  } catch (error) {
    unstable_rethrow(error)
    return null
  }
}
