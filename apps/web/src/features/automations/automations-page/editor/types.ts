import type { TriggerApplication } from '../triggers/automation-trigger-resource-options'
import type { ActionResult } from '@/shared/actions/action-result'
import type {
  Automation,
  AutomationCommand,
  AutomationTrigger,
  AutomationRun,
  AutomationStepResult,
  AutomationOption,
  AutomationsGridPage,
  AutomationsGridQuery,
  AutomationTriggersGridPage,
  AutomationTriggersGridQuery,
  WorkflowMachine,
  WorkflowRunMachine
} from '@/shared/contracts/automation'
import type { WorkflowHistoryRetention } from '@/shared/contracts/scheduled-task'
import type { WebhookDelivery, WebhookEndpoint } from '@/shared/contracts/webhooks'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

export interface AutomationsListPageProps {
  loading?: boolean
  /** What the schedules of the listed workflows can name. */
  machines: WorkflowMachine[]
  automationsPage: AutomationsGridPage
  gridQuery: AutomationsGridQuery
  /** The types the account can give a workflow. */
  machineTypes: readonly WorkflowMachineType[]
  workflowHistoryRetention?: ActionResult<WorkflowHistoryRetention> | null
  canRun?: boolean
  canManageHistoryRetention?: boolean
}

export type WorkflowLastRunStep = Pick<AutomationStepResult, 'stepId' | 'status' | 'startedAt' | 'completedAt'>

export type WorkflowLastRun = Pick<
  AutomationRun,
  'id' | 'trigger' | 'status' | 'targetDeviceId' | 'automationTriggerId' | 'createdAt'
> & { stepResults: WorkflowLastRunStep[] }

export interface WorkflowStarts {
  schedules: AutomationTrigger[]
  endpoints: WebhookEndpoint[]
  deliveries: Array<WebhookDelivery & { endpointId: string; endpointName: string }>
  /** The devices to choose from, for a schedule or a webhook. */
  targets: TriggerApplication[]
  /** The other machines to choose from, for a schedule. */
  hostedMachines: WorkflowRunMachine[]
  /** The types whose machines could not be read. */
  unreadTypes: WorkflowMachineType[]
  /** What the schedules can name. */
  machines: WorkflowMachine[]
  latest: WorkflowLastRun | null
  failedStep?: string
  schedulerTimeZone: string | null
  canStart: boolean
  canSwitchProfile: boolean
}

export interface AutomationEditorPageProps {
  starts?: ActionResult<WorkflowStarts>
  initialAutomation?: Automation | null
  draftOwnerUserId?: string
  initialCommands: AutomationCommand[]
  /** The types a workflow can have here. */
  machineTypes: WorkflowMachineType[]
  /** The type of a workflow that is being created. */
  newType?: WorkflowMachineType
  canRun?: boolean
  canUseAi: boolean
  canManageAi: boolean
}

export interface AutomationTriggersPageProps {
  loading?: boolean
  /** The devices to choose from. */
  targetApps: TriggerApplication[]
  /** The other machines to choose from. */
  hostedMachines: WorkflowRunMachine[]
  /** The types whose machines could not be read. */
  unreadTypes?: WorkflowMachineType[]
  canRun?: boolean
  canCreateApp?: boolean
  /** What the listed schedules can name. */
  machines: WorkflowMachine[]
  initialAutomations: AutomationOption[]
  triggersPage: AutomationTriggersGridPage
  gridQuery: AutomationTriggersGridQuery
}
