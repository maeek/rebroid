import type { OfferedStarter } from '../../starters/starter-tiles'
import type { StarterId } from '../../starters/workflow-starters'
import type { TriggerApplication } from '../triggers/automation-trigger-resource-options'
import type { ActionResult } from '@/shared/actions/action-result'
import type {
  MissingMachines,
  Automation,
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
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { RefusedStep } from '@/shared/model/workflows/refused-step'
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
  /** The other machines to choose from, for a schedule or a webhook. */
  hostedMachines: WorkflowRunMachine[]
  /** The types whose machines could not be read. */
  missing: MissingMachines
  /** What the schedules and webhook listeners can name. */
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
  initialCommands: WorkflowCommand[]
  /** The steps that the account may not use on a kind of machine, for want of a permission. */
  refusedSteps?: readonly RefusedStep[]
  /** The types a workflow can have here. */
  machineTypes: WorkflowMachineType[]
  /** The type of a workflow that is being created, or null for one without a machine. */
  newType?: WorkflowMachineType | null
  /** The common job that a new workflow begins with. */
  starter?: StarterId
  /** The common jobs that an empty workflow can become. */
  starters?: readonly OfferedStarter[]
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
  missing?: MissingMachines
  canRun?: boolean
  canCreateApp?: boolean
  /** What the listed schedules can name. */
  machines: WorkflowMachine[]
  initialAutomations: AutomationOption[]
  triggersPage: AutomationTriggersGridPage
  gridQuery: AutomationTriggersGridQuery
}
