import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'
import type { RunAdHocAi, SuggestAdHocAiPrompts } from '@rebroid/core/contracts/automation-ai'
import type {
  RunAutomation,
  AdHocStep,
  RunAutomationSteps,
  WorkflowRunHistoryQuery as HistoryQuery
} from '@rebroid/core/contracts/automation-runs'
import type {
  AutomationTriggersGridQuery as TriggersQuery,
  CreateAutomationTrigger,
  UpdateAutomationTrigger
} from '@rebroid/core/contracts/automation-triggers'
import type {
  AutomationsGridQuery as GridQuery,
  CreateAutomation,
  RunnableAutomationOption
} from '@rebroid/core/contracts/automations'

export type { AiPromptSuggestion } from '@rebroid/core/contracts/automation-ai'
export type {
  AutomationRun,
  AutomationRunEvent,
  AutomationRunEventPage,
  AutomationRunEventType,
  AutomationRunHistoryRow,
  AutomationRunStatus,
  AutomationRunTrigger,
  AutomationStartPolicy,
  AutomationStepResult,
  WorkflowRunHistoryPage
} from '@rebroid/core/contracts/automation-runs'
export type { AutomationTrigger, AutomationTriggersGridPage } from '@rebroid/core/contracts/automation-triggers'
export type {
  Automation,
  AutomationCommand,
  AutomationGridRow,
  AutomationLastStatus,
  AutomationOption,
  AutomationsGridPage,
  AutomationValidation,
  DraftAutomationYaml as DraftAutomationYamlInput,
  RunnableAutomationOption
} from '@rebroid/core/contracts/automations'

/** A request as web makes it: the client adds the account. */
type WithoutOwner<T> = Omit<T, 'ownerUserId'>

/**
 * A machine that workflows run on. The id of a virtual machine is its UUID on `hostId`. A Docker container is known by
 * its name on its host, which is Rebroid's own without `hostId`, and `containerId` is the one that a run was bound to.
 */
export type WorkflowMachineRef =
  | { kind: 'managed' | 'external'; id: string }
  | { kind: 'virtual-machine'; hostId: string; id: string }
  | { kind: 'container-workspace'; id: string }
  | { kind: 'container'; hostId?: string; id: string; containerId?: string }

export type WorkflowMachine =
  | { kind: 'managed' | 'external'; id: string; name: string }
  | {
      kind: 'virtual-machine'
      hostId: string
      hostName?: string
      id: string
      name: string
      icon: string | null
      color?: string | null
    }
  | { kind: 'container-workspace'; id: string; name: string; imageId?: string; color?: string | null }
  | { kind: 'container'; hostId?: string; hostName?: string; id: string; containerId?: string; name: string }

export type AutomationsGridQuery = WithoutOwner<GridQuery>
export type AutomationTriggersGridQuery = WithoutOwner<TriggersQuery>
export type WorkflowRunHistoryQuery = Omit<
  HistoryQuery,
  'ownerUserId' | 'matchingTargetIds' | 'matchingVirtualMachines'
>

export type SaveAutomationInput = Omit<CreateAutomation, 'ownerUserId' | 'definition'>
export type SaveAutomationTriggerInput = WithoutOwner<CreateAutomationTrigger>
export type UpdateAutomationTriggerInput = WithoutOwner<UpdateAutomationTrigger>

/** A manual run on a device. */
export type RunAutomationInput = Omit<RunAutomation, 'ownerUserId' | 'target' | 'targetDeviceId' | 'draftYaml'> & {
  targetDeviceId: string
}

/** A manual run on a machine that is not a device, or without one: no profile and no start option, which are a device's. */
export interface RunOnMachineInput {
  /** Left out for a workflow that runs without a machine. */
  target?: Exclude<WorkflowTargetRef, { kind: 'device' }>
  inputRevision?: number
  inputs?: Record<string, string>
}

/** How a workflow reaches an external device. */
export type WorkflowConnection = { verified: boolean; connectsForWorkflows?: boolean }

/** A machine in the picker of a run or a schedule. */
export type WorkflowRunMachine = WorkflowMachine & {
  description?: string
  /** Of an external device. */
  connection?: WorkflowConnection
  /** Shown to administrators only: nobody can run a workflow on it until it has an owner. */
  unowned?: boolean
}

export interface WorkflowRunTargets {
  workflows: RunnableAutomationOption[]
  targets: WorkflowRunMachine[]
  missing: MissingMachines
}

/**
 * Why the machines of a type are left out: they could not be read, for a reason that is known or not, or the account
 * cannot use any. A type whose machines were read is not in it, also when there are none.
 */
export type MissingMachines = Partial<
  Record<WorkflowMachineType, 'failed' | 'containerEngineAway' | 'containersUnidentified' | 'dockerOff' | 'notAllowed'>
>

/** Workflow steps run in order on a machine, without a stored workflow. */
export type RunAutomationStepsInput = WithoutOwner<RunAutomationSteps>
/** One workflow step tried on a machine from its Workflows tab. */
export type RunAutomationStepInput = Omit<RunAutomationStepsInput, 'steps' | 'endWithPicture' | 'apiTokenId'> &
  AdHocStep
export type RunAdHocAiAutomationInput = WithoutOwner<RunAdHocAi>
export type SuggestAdHocAiPromptsInput = WithoutOwner<SuggestAdHocAiPrompts>
