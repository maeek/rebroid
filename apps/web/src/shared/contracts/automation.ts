import type { AutomationCommandEditorMetadata } from '@rebroid/core/automation/command-registry'
import type { AutomationCommandOutput, AutomationDefinition, AutomationTag } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities'
import type { ContainerTargetRef, VirtualMachineTargetRef, WorkflowTargetRef } from '@rebroid/core/automation/targets'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type AutomationLastStatus = 'never_run' | 'success' | 'failed' | 'canceled' | 'running'
export type AutomationRunStatus = 'queued' | 'running' | 'success' | 'failed' | 'canceled'
export type AutomationRunTrigger = 'api' | 'manual' | 'schedule' | 'webhook'
type AutomationTriggerType = 'schedule'
export type AutomationStartPolicy = 'require-running' | 'start-if-needed'

/**
 * A machine that workflows run on. The id of a virtual machine is its UUID on `hostId`. A container is known by its
 * name, and `containerId` is the one that a run was bound to.
 */
export type WorkflowMachineRef =
  | { kind: 'managed' | 'external'; id: string }
  | { kind: 'virtual-machine'; hostId: string; id: string }
  | { kind: 'container'; id: string; containerId?: string }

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
  | { kind: 'container'; id: string; containerId?: string; name: string }

export interface Automation {
  /** The machines to choose for each run, with their type. One for now. */
  machineInputs: OrchestratorApiSchemas['WorkflowMachineRequestDto'][]
  configuredSecrets?: string[]
  inputRevision?: number
  id: string
  ownerUserId: string
  name: string
  description: string | null
  tags: AutomationTag[]
  definition: AutomationDefinition
  yaml: string
  lastRunAt: string | null
  lastRunId?: string | null
  lastStatus: AutomationLastStatus
  lastError: string | null
  createdAt: string
  updatedAt: string
}

export type AutomationGridRow = OrchestratorApiSchemas['AutomationGridRowDto']
export type AutomationsGridPage = OrchestratorApiSchemas['AutomationsGridPageDto']
export type AutomationOption = OrchestratorApiSchemas['AutomationOptionDto']
export type RunnableAutomationOption = OrchestratorApiSchemas['RunnableAutomationOptionDto']

type AutomationsGridLastRunFilter = 'all' | 'never' | '7d' | '30d' | '90d'

export interface AutomationsGridQuery {
  page?: number
  pageSize?: number
  q?: string
  tag?: string
  targetDeviceId?: string
  /** The host of the virtual machine whose UUID is `targetDeviceId`. Without it that is a device. */
  targetHostId?: string
  status?: AutomationLastStatus
  lastRun?: AutomationsGridLastRunFilter
  sort?: string
}

export interface AutomationTriggersGridQuery extends AutomationsGridQuery {
  enabled?: 'true' | 'false'
}

export interface AutomationTriggersGridPage {
  items: AutomationTrigger[]
  total: number
  page: number
  pageSize: number
  facets: {
    tags: string[]
    targetDeviceIds: string[]
  }
}

export interface AutomationCommand {
  uses: string
  label: string
  description: string
  requiredPermissions: string[]
  administratorOnly: boolean
  /** What the command uses of its target. See `@rebroid/core/automation/target-capabilities`. */
  needs: TargetCapability[]
  inputSchema: Record<string, unknown>
  outputs: AutomationCommandOutput[]
  editor: AutomationCommandEditorMetadata
}

export interface AutomationStepResult {
  stepId: string
  uses: string
  parentStepId?: string | null
  path?: string
  status: 'success' | 'failed' | 'skipped'
  startedAt: string
  completedAt: string
  output: Record<string, unknown> | null
  error: string | null
}

export type AutomationRunHistoryRow = OrchestratorApiSchemas['AutomationRunHistoryRowDto']

export type WorkflowRunHistoryQuery = Omit<
  OrchestratorApiSchemas['WorkflowRunHistoryQueryDto'],
  'ownerUserId' | 'matchingTargetIds' | 'matchingVirtualMachines'
>
export type WorkflowRunHistoryPage = OrchestratorApiSchemas['WorkflowRunHistoryPageDto']

export interface AutomationRun {
  id: string
  automationId: string
  webhookEndpointId?: string
  automationTriggerId: string | null
  ownerUserId: string
  targetDeviceId: string
  targetKind: 'managed' | 'external' | 'virtual-machine' | 'container'
  /** The host of a virtual machine, whose UUID is in `targetDeviceId`. */
  targetHostId?: string
  /** The container a run is bound to, whose name is in `targetDeviceId`. */
  targetContainerId?: string
  targetAttachmentId?: string | null
  targetProfileMode: string | null
  targetProfileName: string | null
  trigger: AutomationRunTrigger
  status: AutomationRunStatus
  startedAt: string | null
  completedAt: string | null
  stepResults: AutomationStepResult[]
  failureRequestId?: string
  failureCode?: string
  error: string | null
  createdAt: string
  updatedAt: string
}

export interface SaveAutomationInput {
  yaml?: string
  secretChanges?: Record<string, string | null>
  inputRevision?: number
}

export interface RunAutomationInput {
  inputRevision?: number
  inputs?: Record<string, string>
  targetDeviceId: string
  attachmentId?: string
  profileMode?: string | null
  profileName?: string | null
  startPolicy?: AutomationStartPolicy
  useCurrentProfile?: boolean
  shortcutInvocation?: OrchestratorApiSchemas['ShortcutInvocationDto']
}

/** A manual run on a virtual machine or a container: no profile and no start option, which are a device's. */
export interface RunOnMachineInput {
  target: ContainerTargetRef | VirtualMachineTargetRef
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
  Record<WorkflowMachineType, 'failed' | 'engineAway' | 'unidentified' | 'dockerOff' | 'notAllowed'>
>

/** One workflow step tried on a running device from its Workflows tab. */
export type RunAutomationStepInput = Omit<OrchestratorApiSchemas['RunAutomationStepDto'], 'ownerUserId'>

export interface RunAdHocAiAutomationInput extends Omit<
  RunAutomationInput,
  'shortcutInvocation' | 'useCurrentProfile' | 'inputs' | 'inputRevision'
> {
  prompt: string
  conversation?: Array<{ role: 'user' | 'assistant'; content: string }>
  providerId?: string
  modelId?: string
  visionProviderId?: string
  visionModelId?: string
  clientMessageId?: string
  capabilities?: string[]
  agentMode?: 'adaptive' | 'controller' | 'planned'
  rawShellPolicy?: 'deny' | 'allowlisted'
  maxActions?: number
  timeoutMs?: number
}

export type SuggestAdHocAiPromptsInput = Omit<
  OrchestratorApiSchemas['SuggestAdHocAiPromptsDto'],
  'ownerUserId' | 'profileMode'
> & {
  profileMode?: string | null
}

export type AiPromptSuggestion = OrchestratorApiSchemas['AiPromptSuggestionDto']
export type AiPromptSuggestions = OrchestratorApiSchemas['AiPromptSuggestionsDto']
export type DraftAutomationYamlInput = OrchestratorApiSchemas['DraftAutomationYamlDto']

export type AutomationRunEvent = OrchestratorApiSchemas['AutomationRunEventDto']
export type AutomationRunEventType = AutomationRunEvent['type']
export type AutomationRunEventPage = OrchestratorApiSchemas['AutomationRunEventPageDto']

export interface AutomationTrigger {
  inputRevision?: number
  configuredSecrets?: string[]
  id: string
  ownerUserId: string
  name: string
  description: string | null
  automationId: string
  /** The id of a device, or the UUID of a virtual machine. `target` has its host as well. */
  targetDeviceId: string
  target: WorkflowTargetRef
  profileMode: string | null
  profileName: string | null
  enabled: boolean
  tags: AutomationTag[]
  triggerType: AutomationTriggerType
  triggerConfig: Record<string, unknown>
  lastRunAt: string | null
  lastRunId?: string | null
  /** When the last tick started no run. Absent once a run is newer. */
  lastSkippedAt?: string
  nextRunAt: string | null
  lastStatus: AutomationLastStatus
  lastError: string | null
  createdAt: string
  updatedAt: string
}

export interface SaveAutomationTriggerInput {
  inputRevision?: number
  secretChanges?: Record<string, string | null>
  name: string
  description?: string | null
  automationId: string
  /** The machine it runs on. The public API names a device by `targetDeviceId` instead. */
  target?: WorkflowTargetRef
  targetDeviceId?: string
  profileMode?: string | null
  profileName?: string | null
  enabled?: boolean
  tags?: AutomationTag[]
  triggerType: AutomationTriggerType
  triggerConfig: Record<string, unknown>
}

export interface AutomationValidation {
  valid: boolean
  definition: AutomationDefinition | null
  yaml: string | null
  errors: string[]
}
