import 'server-only'
import { serverTimeZone } from '@/i18n/time-zone'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { orchestratorScheduledTasksClient } from '@/server/orchestrator/scheduled-tasks/client'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import type { SetupSettingsFacts } from '@/shared/contracts/first-setup'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'

export const releaseCheckTaskKey = 'check-rebroid-release'
export const imageCheckTaskKey = 'check-image-updates'

const isOn = (tasks: readonly ScheduledTask[], key: string) =>
  tasks.find(({ predefinedKey }) => predefinedKey === key)?.enabled ?? true

/** What the settings step starts from. The setup goes on without what only helps to choose, such as the GPUs. */
export const readSetupSettingsFacts = async (): Promise<SetupSettingsFacts> => {
  const [setup, settings, graphics, manifest, tasks] = await Promise.all([
    orchestratorSettingsClient.getUsageSetup(),
    orchestratorSettingsClient.getSettings(),
    orchestratorAppCatalogClient.getHostGraphics().catch(() => ({ devices: [] })),
    loadFeatureFlags(),
    orchestratorScheduledTasksClient.list().catch(() => [])
  ])
  return {
    setup,
    android: {
      graphics: graphics.devices,
      renderDevice: settings.androidRendering.renderDevice,
      inactivityTimeoutSeconds: settings.defaultInactivityTimeoutSeconds,
      image: settings.defaultContainerImage,
      phonesSupported: manifest?.features.find(({ key }) => key === 'feature.external-devices')?.supported ?? false
    },
    checks: { releases: isOn(tasks, releaseCheckTaskKey), images: isOn(tasks, imageCheckTaskKey) },
    timeZone: serverTimeZone()
  }
}
