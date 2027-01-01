import { AUTOMATION_API_VERSION, AUTOMATION_KIND, type AutomationDefinition } from '@rebroid/core/automation/definition'
import { targetMachineTypes } from '@rebroid/core/automation/machine-types'
import { isManagementStep } from '@rebroid/core/automation/management/action'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorAutomationsClient } from './client'
import { admitSteps } from './start-admission'
import type { requireAutomationUser } from './action-helpers'
import type { RunAutomationStepsInput } from '@/shared/contracts/automation'

type AutomationUser = Awaited<ReturnType<typeof requireAutomationUser>>
type StepMachine = Pick<RunAutomationStepsInput, 'target' | 'targetDeviceId' | 'attachmentId'>

/**
 * Runs steps in order on a machine, without a stored workflow. Every step is checked as in a saved one. It never
 * starts a device or picks its profile. The API token of the account goes along, to be checked again before each step.
 */
export const startSteps = async (
  user: AutomationUser,
  machine: StepMachine,
  steps: RunAutomationStepsInput['steps'],
  { endWithPicture = false }: Pick<RunAutomationStepsInput, 'endWithPicture'> = {}
) => {
  if (steps.some(({ uses }) => uses === 'ai.run'))
    throw new PublicActionError('Try AI steps from the device agent instead.', { code: 'validation' })
  // They name their object themselves, and an assistant has the actions for them.
  const managing = steps.find(({ uses }) => isManagementStep(uses) || uses === workflowRunUses)
  if (managing)
    throw new PublicActionError(`"${managing.uses}" only runs in a workflow, not as a single step on a machine.`, {
      code: 'validation'
    })
  const target = machine.target ?? { kind: 'device' as const, id: machine.targetDeviceId ?? '' }
  const definition: AutomationDefinition = {
    apiVersion: AUTOMATION_API_VERSION,
    kind: AUTOMATION_KIND,
    metadata: { name: 'Step trial' },
    spec: {
      inputs: [{ key: 'machine', type: targetMachineTypes[target.kind], required: true }],
      steps: steps.map(({ uses, with: input }, index) => ({ id: `step-${index + 1}`, uses, with: input }))
    }
  }
  await admitSteps(user, { target, attachmentId: machine.attachmentId }, definition)
  return orchestratorAutomationsClient.runSteps(user.ownerUserId, {
    ...machine,
    steps,
    ...(endWithPicture && { endWithPicture }),
    ...(user.tokenId && { apiTokenId: user.tokenId })
  })
}
