import { cutText } from '@rebroid/core/text/cut-text'
import { fieldValuesEqual } from '@/components/ui/field-changes'
import { cronToSchedule, defaultSchedule, scheduleToCron } from '@/shared/model/automation-schedule'
import { machineTarget, workflowMachineType } from '@/shared/model/workflows/workflow-machine'
import { appProfileMode, appProfileName, getScheduleCron, getStartPolicy } from './automation-trigger-utils'
import type { ScheduleMachine, TriggerFormState } from './automation-trigger-types'
import type { ApplicationProfileMode } from '@/shared/contracts/application'
import type {
  AutomationOption,
  AutomationTrigger,
  SaveAutomationTriggerInput,
  UpdateAutomationTriggerInput
} from '@/shared/contracts/automation'

/** The proposed name of a new schedule, in the active language. */
export type ScheduleNaming = {
  /** "Daily check on Pixel 9". */
  named: (workflow: string, target: string) => string
  /** The name before a workflow and target are chosen. */
  untitled: string
}

const defaultTriggerName = (
  naming: ScheduleNaming,
  automation: AutomationOption | undefined,
  machine: ScheduleMachine | undefined
) => {
  if (automation && machine) return cutText(naming.named(automation.name, machine.name), 120)
  if (automation && workflowMachineType(automation) === null) return cutText(automation.name, 120)
  return naming.untitled
}

const targetStartPolicy = (
  machine: ScheduleMachine | undefined,
  previous?: TriggerFormState
): TriggerFormState['startPolicy'] => {
  if (machine?.kind === 'external') return 'require-running'
  if (previous && !previous.external) return previous.startPolicy
  return 'start-if-needed'
}

export const newTriggerFormState = ({
  naming,
  automation,
  machine
}: {
  naming: ScheduleNaming
  automation: AutomationOption | undefined
  machine: ScheduleMachine | undefined
}): TriggerFormState => ({
  name: defaultTriggerName(naming, automation, machine),
  description: '',
  automationId: automation?.id ?? '',
  target: machine ? machineTarget(machine) : null,
  ...(machine?.kind === 'external' && { external: true }),
  profileMode: appProfileMode(machine?.app),
  profileName: appProfileName(machine?.app),
  enabled: true,
  tags: [],
  schedule: defaultSchedule,
  startPolicy: targetStartPolicy(machine)
})

export const editTriggerFormState = ({
  trigger,
  machine
}: {
  trigger: AutomationTrigger
  machine: ScheduleMachine | undefined
}): TriggerFormState => ({
  id: trigger.id,
  ...(trigger.changedByAssistant && { changedByAssistant: true }),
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
  target: trigger.target ?? null,
  ...(machine?.kind === 'external' && { external: true }),
  profileMode: (trigger.profileMode as ApplicationProfileMode | null) ?? appProfileMode(machine?.app),
  profileName: trigger.profileName ?? appProfileName(machine?.app),
  enabled: trigger.enabled,
  tags: trigger.tags,
  schedule: cronToSchedule(getScheduleCron(trigger)),
  startPolicy: getStartPolicy(trigger)
})

/** The form on another machine. A device brings its own profile and start option; other machines have none. */
export const applyTriggerMachine = (
  naming: ScheduleNaming,
  form: TriggerFormState,
  machine: ScheduleMachine | undefined,
  workflow?: AutomationOption,
  previous?: ScheduleMachine
): TriggerFormState => ({
  ...form,
  name:
    !form.id && workflow && form.name === defaultTriggerName(naming, workflow, previous)
      ? defaultTriggerName(naming, workflow, machine)
      : form.name,
  target: machine ? machineTarget(machine) : null,
  external: machine?.kind === 'external',
  startPolicy: targetStartPolicy(machine, form),
  profileMode: appProfileMode(machine?.app),
  profileName: appProfileName(machine?.app)
})

/** The form for another workflow, on `machine` when that is not the one it already has. */
export const applyTriggerWorkflow = (
  naming: ScheduleNaming,
  form: TriggerFormState,
  workflow: AutomationOption | undefined,
  previousWorkflow: AutomationOption | undefined,
  machine: ScheduleMachine | undefined,
  previousMachine: ScheduleMachine | undefined
): TriggerFormState => ({
  ...(machine === previousMachine ? form : applyTriggerMachine(naming, form, machine)),
  automationId: workflow?.id ?? '',
  inputs: {},
  configuredSecrets: [],
  secretChanges: {},
  name:
    !form.id && form.name === defaultTriggerName(naming, previousWorkflow, previousMachine)
      ? defaultTriggerName(naming, workflow, machine)
      : form.name
})

/** What only a device takes. */
const deviceOptions = (form: TriggerFormState) => ({
  profileMode: form.external ? null : form.profileMode,
  profileName: form.external ? null : form.profileName.trim() || 'default'
})

export const triggerFormSavePayload = (form: TriggerFormState) => {
  const onDevice = form.target?.kind === 'device'
  return {
    name: form.name.trim(),
    description: form.description.trim() || null,
    automationId: form.automationId,
    ...(form.target && { target: form.target }),
    ...(onDevice && deviceOptions(form)),
    enabled: form.enabled,
    tags: form.tags,
    triggerType: 'schedule' as const,
    ...(form.secretChanges && Object.keys(form.secretChanges).length > 0 && { secretChanges: form.secretChanges }),
    triggerConfig: {
      ...(form.inputs && { inputs: form.inputs }),
      cronExpression: scheduleToCron(form.schedule),
      ...(onDevice && { startPolicy: form.startPolicy })
    }
  } satisfies SaveAutomationTriggerInput
}

export const triggerFormUpdatePayload = (
  form: TriggerFormState,
  baseline: TriggerFormState
): UpdateAutomationTriggerInput => {
  const next = triggerFormSavePayload(form)
  const previous = triggerFormSavePayload(baseline)
  const { cronExpression, startPolicy } = next.triggerConfig
  const triggerConfig = {
    ...(JSON.stringify(next.triggerConfig.inputs) !== JSON.stringify(previous.triggerConfig.inputs) && {
      inputs: next.triggerConfig.inputs ?? {}
    }),
    ...(cronExpression !== previous.triggerConfig.cronExpression && { cronExpression }),
    ...(startPolicy && startPolicy !== previous.triggerConfig.startPolicy && { startPolicy })
  }
  return {
    ...(form.inputRevision !== undefined && { inputRevision: form.inputRevision }),
    ...(next.secretChanges && { secretChanges: next.secretChanges }),
    // Of a schedule that an assistant changed something is always sent, because only then it counts as looked at.
    ...((next.name !== previous.name || form.changedByAssistant) && { name: next.name }),
    ...(next.description !== previous.description && { description: next.description }),
    ...(next.automationId !== previous.automationId && { automationId: next.automationId }),
    ...(form.target && !fieldValuesEqual(form.target, baseline.target) && { target: form.target }),
    ...(next.profileMode !== undefined &&
      next.profileMode !== previous.profileMode && { profileMode: next.profileMode }),
    ...(next.profileName !== undefined &&
      next.profileName !== previous.profileName && { profileName: next.profileName }),
    ...(next.enabled !== previous.enabled && { enabled: next.enabled }),
    ...(JSON.stringify(next.tags) !== JSON.stringify(previous.tags) && { tags: next.tags }),
    ...(Object.keys(triggerConfig).length > 0 && { triggerConfig })
  }
}
