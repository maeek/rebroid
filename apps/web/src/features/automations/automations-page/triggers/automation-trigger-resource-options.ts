import { workflowConnection, workflowConnectionText } from '@/shared/model/workflows/external-connection'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import type { AndroidApplication } from '@/shared/contracts/application'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { useTranslations } from 'next-intl'

/** Translator for the workflow and device choices of a schedule or webhook listener. */
export type TriggerOptionsTranslator = ReturnType<typeof useTranslations<'automationTriggers.options'>>

/** `workflows.map(triggerWorkflowOption(t))`: a workflow as a combobox option. */
export const triggerWorkflowOption = (t: TriggerOptionsTranslator) => (workflow: AutomationOption) => {
  const summary = t('workflowSummary', { count: workflow.topLevelStepCount, id: workflow.id })
  return {
    value: workflow.id,
    label: workflow.name,
    description: [workflow.description, summary].filter(Boolean).join(' · '),
    keywords: workflow.tags.map(tag => tag.name)
  }
}

export const toTriggerApplication = ({ id, name, apk, runtime, storage }: AndroidApplication) => ({
  kind: 'managed' as const,
  id,
  name,
  apk: { packageName: apk.packageName },
  runtime: { image: runtime.image },
  storage: {
    profileMode: storage.profileMode,
    profileName: storage.profileName,
    savedProfiles: storage.savedProfiles
  }
})
export const toTriggerExternalDevice = (device: ExternalDevice) => ({
  kind: 'external' as const,
  id: device.id,
  name: device.name,
  transport: device.transport,
  ...workflowConnection(device)
})

export type TriggerApplication = ReturnType<typeof toTriggerApplication> | ReturnType<typeof toTriggerExternalDevice>

/** `targets.map(triggerApplicationOption(t))`: a target device as a combobox option. */
export const triggerApplicationOption = (t: TriggerOptionsTranslator) => (application: TriggerApplication) => {
  return {
    Artwork: application.kind === 'external' ? ExternalDeviceArtwork : undefined,
    value: application.id,
    label: application.name,
    description:
      application.kind === 'external'
        ? `${application.transport.toUpperCase()} · ${workflowConnectionText(t, application)}`
        : [application.apk.packageName, application.runtime.image, application.id].filter(Boolean).join(' · ')
  }
}
