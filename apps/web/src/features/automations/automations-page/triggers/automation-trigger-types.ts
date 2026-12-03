import type { ApplicationProfileMode } from '@/shared/contracts/application'
import type { AutomationStartPolicy } from '@/shared/contracts/automation'
import type { ScheduleDraft } from '@/shared/model/automation-schedule'
import type { AutomationTag } from '@rebroid/automation-core/definition'

export type TriggerFormState = {
  inputRevision?: number
  inputs?: Record<string, string>
  secretChanges?: Record<string, string | null>
  configuredSecrets?: string[]
  id?: string
  name: string
  description: string
  automationId: string
  targetDeviceId: string
  external?: boolean
  profileMode: ApplicationProfileMode
  profileName: string
  enabled: boolean
  tags: AutomationTag[]
  schedule: ScheduleDraft
  startPolicy: AutomationStartPolicy
}
