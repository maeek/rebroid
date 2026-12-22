import { cutText } from '@rebroid/core/text/cut-text'
import { cronToSchedule, defaultSchedule, scheduleToCron } from '@/shared/model/automation-schedule'
import { appProfileMode, appProfileName, getScheduleCron, getStartPolicy } from './automation-trigger-utils'
import type { TriggerApplication } from './automation-trigger-resource-options'
import type { TriggerFormState } from './automation-trigger-types'
import type { ApplicationProfileMode } from '@/shared/contracts/application'
import type { AutomationOption, AutomationTrigger, SaveAutomationTriggerInput } from '@/shared/contracts/automation'

/** The proposed name of a new schedule, in the active language. */
export type ScheduleNaming = {
  /** "Daily check on Pixel 9". */
  named: (workflow: string, target: string) => string
  /** The name before a workflow and target are chosen. */
  untitled: string
}

export const defaultTriggerName = (
  naming: ScheduleNaming,
  automation: AutomationOption | undefined,
  app: TriggerApplication | undefined
) => {
  if (automation && app) {
    return cutText(naming.named(automation.name, app.name), 120)
  }

  return naming.untitled
}

const targetStartPolicy = (
  app: TriggerApplication | undefined,
  previous?: TriggerFormState
): TriggerFormState['startPolicy'] => {
  if (app && 'transport' in app) return 'require-running'
  if (previous && !previous.external) return previous.startPolicy
  return 'start-if-needed'
}

export const newTriggerFormState = ({
  naming,
  automation,
  app
}: {
  naming: ScheduleNaming
  automation: AutomationOption | undefined
  app: TriggerApplication | undefined
}): TriggerFormState => ({
  name: defaultTriggerName(naming, automation, app),
  description: '',
  automationId: automation?.id ?? '',
  targetDeviceId: app?.id ?? '',
  ...(app && 'transport' in app && { external: true }),
  profileMode: appProfileMode(app),
  profileName: appProfileName(app),
  enabled: true,
  tags: [],
  schedule: defaultSchedule,
  startPolicy: targetStartPolicy(app)
})

export const editTriggerFormState = ({
  trigger,
  app
}: {
  trigger: AutomationTrigger
  app: TriggerApplication | undefined
}): TriggerFormState => ({
  id: trigger.id,
  ...(trigger.triggerConfig.inputs !== null &&
    typeof trigger.triggerConfig.inputs === 'object' && {
      inputs: Object.fromEntries(
        Object.entries(trigger.triggerConfig.inputs).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string'
        )
      )
    }),
  ...(trigger.configuredSecrets && { configuredSecrets: trigger.configuredSecrets }),
  ...(trigger.inputRevision !== undefined && { inputRevision: trigger.inputRevision }),
  name: trigger.name,
  description: trigger.description ?? '',
  automationId: trigger.automationId,
  targetDeviceId: trigger.targetDeviceId,
  ...(app && 'transport' in app && { external: true }),
  profileMode: (trigger.profileMode as ApplicationProfileMode | null) ?? appProfileMode(app),
  profileName: trigger.profileName ?? appProfileName(app),
  enabled: trigger.enabled,
  tags: trigger.tags,
  schedule: cronToSchedule(getScheduleCron(trigger)),
  startPolicy: getStartPolicy(trigger)
})

export const applyTriggerTargetApplication = (
  naming: ScheduleNaming,
  form: TriggerFormState,
  targetDeviceId: string,
  app: TriggerApplication | undefined,
  workflow?: AutomationOption,
  previousApp?: TriggerApplication
): TriggerFormState => ({
  ...form,
  name:
    !form.id && workflow && form.name === defaultTriggerName(naming, workflow, previousApp)
      ? defaultTriggerName(naming, workflow, app)
      : form.name,
  targetDeviceId,
  external: Boolean(app && 'transport' in app),
  startPolicy: targetStartPolicy(app, form),
  profileMode: appProfileMode(app),
  profileName: appProfileName(app)
})

export const applyTriggerWorkflow = (
  naming: ScheduleNaming,
  form: TriggerFormState,
  workflow: AutomationOption | undefined,
  previousWorkflow: AutomationOption | undefined,
  app: TriggerApplication | undefined
): TriggerFormState => ({
  ...form,
  automationId: workflow?.id ?? '',
  inputs: {},
  configuredSecrets: [],
  secretChanges: {},
  name:
    !form.id && app && form.name === defaultTriggerName(naming, previousWorkflow, app)
      ? defaultTriggerName(naming, workflow, app)
      : form.name
})

export const triggerFormSavePayload = (form: TriggerFormState) =>
  ({
    name: form.name.trim(),
    description: form.description.trim() || null,
    automationId: form.automationId,
    targetDeviceId: form.targetDeviceId,
    profileMode: form.external ? null : form.profileMode,
    profileName: form.external ? null : form.profileName.trim() || 'default',
    enabled: form.enabled,
    tags: form.tags,
    triggerType: 'schedule',
    ...(form.secretChanges && Object.keys(form.secretChanges).length > 0 && { secretChanges: form.secretChanges }),
    triggerConfig: {
      ...(form.inputs && { inputs: form.inputs }),
      cronExpression: scheduleToCron(form.schedule),
      startPolicy: form.startPolicy
    }
  }) satisfies SaveAutomationTriggerInput

export const triggerFormUpdatePayload = (
  form: TriggerFormState,
  baseline: TriggerFormState
): Partial<SaveAutomationTriggerInput> => {
  const next = triggerFormSavePayload(form)
  const previous = triggerFormSavePayload(baseline)
  const { cronExpression, startPolicy } = next.triggerConfig
  const triggerConfig = {
    ...(JSON.stringify(next.triggerConfig.inputs) !== JSON.stringify(previous.triggerConfig.inputs) && {
      inputs: next.triggerConfig.inputs ?? {}
    }),
    ...(cronExpression !== previous.triggerConfig.cronExpression && { cronExpression }),
    ...(startPolicy !== previous.triggerConfig.startPolicy && { startPolicy })
  }
  return {
    ...(form.inputRevision !== undefined && { inputRevision: form.inputRevision }),
    ...(next.secretChanges && { secretChanges: next.secretChanges }),
    ...(next.name !== previous.name && { name: next.name }),
    ...(next.description !== previous.description && { description: next.description }),
    ...(next.automationId !== previous.automationId && { automationId: next.automationId }),
    ...(next.targetDeviceId !== previous.targetDeviceId && { targetDeviceId: next.targetDeviceId }),
    ...(next.profileMode !== previous.profileMode && { profileMode: next.profileMode }),
    ...(next.profileName !== previous.profileName && { profileName: next.profileName }),
    ...(next.enabled !== previous.enabled && { enabled: next.enabled }),
    ...(JSON.stringify(next.tags) !== JSON.stringify(previous.tags) && { tags: next.tags }),
    ...(Object.keys(triggerConfig).length > 0 && { triggerConfig })
  }
}
