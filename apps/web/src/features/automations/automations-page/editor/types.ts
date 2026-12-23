import type { TriggerApplication } from '../triggers/automation-trigger-resource-options'
import type { ActionResult } from '@/shared/actions/action-result'
import type { ApplicationName } from '@/shared/contracts/application'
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
  WorkflowMachine
} from '@/shared/contracts/automation'
import type { WorkflowHistoryRetention } from '@/shared/contracts/scheduled-task'
import type { WebhookDelivery, WebhookEndpoint } from '@/shared/contracts/webhooks'
import type { AvailableMachineType } from '@/shared/model/workflows/workflow-machine'

export interface AutomationsListPageProps {
  loading?: boolean
  initialApplications: WorkflowMachine[]
  automationsPage: AutomationsGridPage
  gridQuery: AutomationsGridQuery
  /** The types the account can give a workflow. */
  machineTypes: readonly AvailableMachineType[]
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
  targets: TriggerApplication[]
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
  machineTypes: AvailableMachineType[]
  /** The type of a workflow that is being created. */
  newType?: AvailableMachineType
  canRun?: boolean
  canUseAi: boolean
  canManageAi: boolean
}

export interface AutomationTriggersPageProps {
  loading?: boolean
  targetApps: TriggerApplication[]
  canRun?: boolean
  canCreateApp?: boolean
  initialApplications: Array<ApplicationName & { external?: boolean }>
  initialAutomations: AutomationOption[]
  triggersPage: AutomationTriggersGridPage
  gridQuery: AutomationTriggersGridQuery
}
