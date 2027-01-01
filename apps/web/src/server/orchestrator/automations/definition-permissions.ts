import { isSelectableAiCapability } from '@rebroid/core/automation/ai-run'
import {
  stepUsesAi,
  visitAutomationSteps,
  type AutomationActionStep,
  type AutomationDefinition,
  type AutomationDefinitionStep,
  type AutomationMachinesStep
} from '@rebroid/core/automation/definition'
import { machineTypeTargets } from '@rebroid/core/automation/machine-types'
import { isManagementStep } from '@rebroid/core/automation/management/action'
import { externalDefinitionIssue, type WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import 'server-only'
import { forbiddenError } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { hasPermission } from '@/shared/permissions/permissions'
import { OrchestratorRequestError } from '../request'
import {
  assertAutomationPermission,
  assertCommand,
  assertMayViewTarget,
  assertRawShellPermission,
  canUseAutomationCommand,
  defaultAiCapabilitiesFor,
  unsupportedCommandError,
  type CurrentAutomationUser
} from './action-helpers'
import {
  assertAssistantMay,
  assertAssistantStep,
  assertAssistantTarget,
  assistantMayUseStep,
  isAssistant
} from './assistant-rules'
import { orchestratorAutomationsClient } from './client'
import { assertShellRules } from './shell-rules'
import {
  assertMayUseKind,
  assertWorkflowType,
  kindOf,
  mayRunOn,
  StepPermissionError,
  targetKindOf
} from './target-permissions'
import type { PlannedTrigger, SeenObjects } from '@/server/public-api/steps/step-access'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { CheckedWorkflowYaml, WorkflowStepProblem } from '@/shared/contracts/workflow-steps'

/** What a workflow is about to run on, or null for one that runs without a machine. */
type Target = WorkflowTargetOffer | null

interface CheckOptions {
  /** What starts the workflow later. Its limits and bans then count as well. */
  trigger?: PlannedTrigger
  /** The inputs that the deliveries of a webhook fill in. */
  delivered?: readonly string[]
  /**
   * Leaves out the management steps, which web checks when each runs. One right that the account lost then does not
   * keep the other steps from cleaning up.
   */
  withoutManagement?: true
  /** The workflows around this one, which run it. */
  checked?: readonly string[]
}

type Problem = WorkflowStepProblem & { error: PublicActionError }

/** Collects what is wrong. Anything but a refusal is thrown. */
class Problems {
  readonly found: Problem[] = []

  add(stepId: string | null, field: string | null, error: PublicActionError) {
    const { message } = error
    const isKnown = this.found.some(other => other.stepId === stepId && other.message === message)
    if (!isKnown) this.found.push({ stepId, field, message, error })
  }

  attempt(stepId: string | null, field: string | null, check: () => void) {
    try {
      check()
      return true
    } catch (error) {
      if (!(error instanceof PublicActionError)) throw error
      this.add(stepId, field, error)
      return false
    }
  }
}

const invalid = (message: string) => new PublicActionError(message, { code: 'validation', status: 400 })

const checkMachineKind = (user: CurrentAutomationUser, on: WorkflowTargetOffer) => {
  assertMayUseKind(user, kindOf(on))
  assertAssistantTarget(user, on)
}

/** The machines of a block can be of another type than that of the workflow, and the run does not ask about them. */
const checkBlock = (user: CurrentAutomationUser, step: AutomationMachinesStep, trigger?: PlannedTrigger) => {
  const kind = machineTypeTargets[step.machineType]
  checkMachineKind(user, kind)
  assertMayViewTarget(user, kind)
  if (kind === 'container' && trigger === 'webhook')
    throw forbiddenError('Workflows that a webhook starts can never use Docker containers.')
  if (!step.startIfNeeded) return
  assertAutomationPermission(user, 'applications:start')
  assertAssistantMay(user, 'android.power')
}

const checkWorkflowRun = (user: CurrentAutomationUser, trigger?: PlannedTrigger) => {
  if (trigger === 'webhook') throw forbiddenError('Workflows that a webhook starts can never run another workflow.')
  if (!hasPermission(user.permissions, 'automations:run'))
    throw new StepPermissionError({ uses: workflowRunUses, permission: 'automations:run' }, null)
  if (user.tokenId !== undefined && !user.scopes?.includes('runs:start'))
    throw forbiddenError('This token needs the scope runs:start.')
  assertAssistantMay(user, 'workflow.run')
}

const isMissing = (error: unknown) => error instanceof OrchestratorRequestError && error.status === 404

/**
 * Checks what another workflow does that a token or an assistant has this one run. A run that a token starts keeps its
 * scopes, but one that is saved for later has the rights of the account.
 */
const checkChildWorkflow = async (
  user: CurrentAutomationUser,
  { id: stepId, with: { workflow } }: AutomationActionStep,
  problems: Problems,
  { trigger, checked = [] }: CheckOptions
) => {
  const id = (workflow as { id?: unknown } | undefined)?.id
  if (typeof id !== 'string') {
    // What an assistant saves keeps to its rules in every run, whichever workflow that is.
    if (!isAssistant(user)) problems.add(stepId, 'workflow', invalid('A token has to name the workflow here.'))
    return
  }
  if (checked.includes(id)) return
  const child = await orchestratorAutomationsClient.get(user.ownerUserId, id).catch((error: unknown) => {
    if (isMissing(error)) return undefined
    throw error
  })
  if (!child) return
  const { found } = await findProblems(user, child.definition, undefined, { trigger, checked: [...checked, id] })
  for (const { error } of found)
    problems.add(
      stepId,
      'workflow',
      new PublicActionError(`"${child.name}": ${error.message}`, { code: error.code, status: error.status })
    )
}

/** The steps that the machine of the workflow, or that of a block, does. */
class NativeSteps {
  /** What the AI agent may use when nothing else is named. Undefined when no step needs to know. */
  defaultAiCapabilities: string[] | undefined
  private readonly commandByUses: ReadonlyMap<string, AutomationCommand>

  constructor(
    private readonly user: CurrentAutomationUser,
    private readonly commands: readonly AutomationCommand[]
  ) {
    this.commandByUses = new Map(commands.map(command => [command.uses, command]))
  }

  assertRunsOnPhone(definition: AutomationDefinition) {
    // Only a managed device has Android's system, so a command that is not in the list counts as unsupported.
    const issue = externalDefinitionIssue(definition, uses => this.commandByUses.get(uses)?.needs ?? ['android-system'])
    if (issue) throw invalid(issue)
  }

  check(step: AutomationActionStep, on: Target) {
    const { user } = this
    this.assertCommand(step.uses, on)
    assertAssistantStep(user, step, on)
    assertShellRules(user, step)
    // A command's own permissions do not tell that one of its steps names an AI model.
    if (stepUsesAi(step) && !hasPermission(user.permissions, 'automations:run-ai'))
      throw new StepPermissionError({ uses: step.uses, permission: 'automations:run-ai' }, on)
    if (step.uses === 'ai.run' && on) this.checkAgent(step, on)
  }

  private assertCommand(uses: string, on: Target) {
    const command = this.commandByUses.get(uses)
    if (!command) throw unsupportedCommandError(uses)
    assertCommand(this.user, on, command)
  }

  private checkAgent(step: AutomationActionStep, on: WorkflowTargetOffer) {
    const { user, commands } = this
    if (step.with.rawShellPolicy === 'allowlisted') assertRawShellPermission(user, commands)
    const { capabilities } = step.with
    if (capabilities === undefined) {
      this.defaultAiCapabilities ??= defaultAiCapabilitiesFor(
        commands.filter(
          command =>
            canUseAutomationCommand(user, command) &&
            mayRunOn(user, on, command) &&
            assistantMayUseStep(user, command.uses, on)
        )
      )
      return
    }
    if (!Array.isArray(capabilities) || !capabilities.every(uses => typeof uses === 'string'))
      throw invalid('AI capabilities must be a list of command names.')
    for (const capability of capabilities) {
      const uses = capability.trim()
      if (!isSelectableAiCapability(uses)) throw invalid(`Command "${uses}" is unavailable to the device agent.`)
      this.assertCommand(uses, on)
      assertAssistantStep(user, { uses, with: {} }, on)
    }
  }
}

/** The lists that are written in the workflow, by the loop or the block that goes through them. */
const writtenLists = (steps: AutomationDefinitionStep[]) => {
  const written = new Set<string>()
  const isWritten = (list: unknown) =>
    Array.isArray(list) || (typeof list === 'object' && list !== null && 'source' in list && list.source === 'literal')
  visitAutomationSteps(steps, step => {
    if ('uses' in step) return
    if (step.type === 'repeat' && step.forEach && isWritten(step.forEach.items)) written.add(step.id)
    if (step.type === 'machines' && isWritten(step.on)) written.add(step.id)
  })
  return written
}

const usesManagement = ({ spec }: AutomationDefinition) => {
  let found = false
  visitAutomationSteps(spec.steps, step => {
    found ||= 'uses' in step && isManagementStep(step.uses)
  })
  return found
}

/**
 * Loaded only for a workflow with such steps. The steps are made of the operations of the public API, and some of those
 * save and start workflows through this module.
 */
const managementCheck = async (
  user: CurrentAutomationUser,
  { spec }: AutomationDefinition,
  { trigger, delivered = [] }: CheckOptions
) => {
  const [{ checkManagementStep }, { managementSteps }, { deliveredValues }] = await Promise.all([
    import('@/server/public-api/steps/step-access'),
    import('@/server/public-api/steps/management-steps'),
    import('@/server/public-api/steps/delivered-values')
  ])
  const isDelivered = deliveredValues(spec.steps, delivered)
  const written = writtenLists(spec.steps)
  const creators = new Map<string, string>()
  return (problems: Problems, step: AutomationActionStep, block?: AutomationMachinesStep) => {
    const seen: SeenObjects = ref => {
      // The machine of a listener is picked by the person who saves it, and that of a block comes from its list.
      if (ref.source === 'runContext') return !block || isSeenList(block)
      return creators.get(ref.stepId) === ref.outputKey || written.has(ref.stepId)
    }
    const isSeenList = ({ id, on }: AutomationMachinesStep) =>
      written.has(id) || (!Array.isArray(on) && on.source === 'stepOutput' && written.has(on.stepId))
    checkManagementStep(user, step, {
      trigger,
      seen,
      isDelivered,
      report: (field, error) => problems.add(step.id, field, error)
    })
    const created = managementSteps.get(step.uses)?.facts.creates?.output
    if (created !== undefined) creators.set(step.id, created)
  }
}

const findProblems = async (
  user: CurrentAutomationUser,
  definition: AutomationDefinition,
  target: Target | undefined,
  options: CheckOptions
) => {
  const { trigger, withoutManagement } = options
  const problems = new Problems()
  const on = target === undefined ? targetKindOf(definition) : target
  const isUsable = problems.attempt(null, null, () => {
    if (target) assertMayUseKind(user, kindOf(target))
    if (target !== undefined) assertWorkflowType(definition, target && kindOf(target))
    if (on) checkMachineKind(user, on)
    if (on === 'external-device') assertAutomationPermission(user, 'devices:use-external')
  })
  const native = new NativeSteps(user, await orchestratorAutomationsClient.listCommands())
  if (isUsable && on === 'external-device') problems.attempt(null, null, () => native.assertRunsOnPhone(definition))
  const checkManagement =
    !withoutManagement && usesManagement(definition) ? await managementCheck(user, definition, options) : undefined
  const unusableBlocks = new Set<string>()
  const childRuns: AutomationActionStep[] = []
  visitAutomationSteps(definition.spec.steps, (step, block) => {
    if (!('uses' in step)) {
      if (step.type === 'machines' && !problems.attempt(step.id, 'on', () => checkBlock(user, step, trigger)))
        unusableBlocks.add(step.id)
      return
    }
    if (isManagementStep(step.uses)) {
      checkManagement?.(problems, step, block)
      return
    }
    if (step.uses === workflowRunUses) {
      if (problems.attempt(step.id, null, () => checkWorkflowRun(user, trigger))) childRuns.push(step)
      return
    }
    // What is wrong with the machine is said once, and not at each of its steps.
    if (block ? unusableBlocks.has(block.id) : !isUsable) return
    problems.attempt(step.id, null, () => native.check(step, block ? machineTypeTargets[block.machineType] : on))
  })
  const isForLater = target === undefined || trigger !== undefined
  if ((user.tokenId !== undefined || isAssistant(user)) && isForLater && !withoutManagement)
    for (const step of childRuns) await checkChildWorkflow(user, step, problems, options)
  return { found: problems.found, defaultAiCapabilities: native.defaultAiCapabilities }
}

/**
 * Checks every step of a workflow on the type of machine it declares, and refuses the first that the account may not
 * use. `target` is what it is about to run on, which has to be of that type, or null for a run without a machine.
 * Without `target` the workflow is only being saved.
 */
export const assertDefinitionPermissions = async (
  user: CurrentAutomationUser,
  definition: AutomationDefinition,
  target?: Target,
  options: CheckOptions = {}
) => {
  const { found, defaultAiCapabilities } = await findProblems(user, definition, target, options)
  if (found.length > 0) throw found[0].error
  return defaultAiCapabilities
}

export const validatePermittedWorkflowYaml = async (user: CurrentAutomationUser, yaml: string) => {
  const validation = await orchestratorAutomationsClient.validateYaml(yaml)
  if (validation.definition) await assertDefinitionPermissions(user, validation.definition)
  return validation
}

/** Checks a workflow for the editor, which shows everything that is wrong with it at the steps. */
export const checkWorkflowYaml = async (user: CurrentAutomationUser, yaml: string): Promise<CheckedWorkflowYaml> => {
  const validation = await orchestratorAutomationsClient.validateYaml(yaml)
  if (!validation.definition) return { ...validation, problems: [] }
  const { found } = await findProblems(user, validation.definition, undefined, {})
  const problems = found.map(({ stepId, field, message }) => ({ stepId, field, message }))
  return {
    ...validation,
    valid: validation.valid && problems.length === 0,
    errors: [...validation.errors, ...problems.map(({ message }) => message)],
    problems
  }
}
