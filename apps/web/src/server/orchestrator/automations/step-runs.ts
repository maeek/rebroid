import { AUTOMATION_API_VERSION, AUTOMATION_KIND, type AutomationDefinition } from '@rebroid/core/automation/definition'
import { targetMachineTypes } from '@rebroid/core/automation/machine-types'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import {
  assertCurrentExternalAttachment,
  assertDefinitionPermissions,
  assertMayViewTarget,
  assertTargetApplication,
  type requireAutomationUser
} from './action-helpers'
import { orchestratorAutomationsClient } from './client'
import type { RunAutomationStepsInput } from '@/shared/contracts/automation'

type AutomationUser = Awaited<ReturnType<typeof requireAutomationUser>>
type StepMachine = Pick<RunAutomationStepsInput, 'target' | 'targetDeviceId' | 'attachmentId'>

/** What the steps run on, once the account may use it. The orchestrator checks who owns it. */
const offerOf = async (user: AutomationUser, { target, targetDeviceId, attachmentId }: StepMachine) => {
  if (target && target.kind !== 'device') {
    assertMayViewTarget(user, target.kind)
    return target.kind
  }
  const external = await assertTargetApplication(target?.id ?? targetDeviceId ?? '')
  assertCurrentExternalAttachment(external, attachmentId)
  return external ? 'external-device' : 'device'
}

/**
 * Runs steps in order on a machine, without a stored workflow. Every step is checked as in a saved one. It never
 * starts a device or picks its profile. The API token of the account goes along, to be checked again before each step.
 */
export const startSteps = async (
  user: AutomationUser,
  machine: StepMachine,
  steps: RunAutomationStepsInput['steps']
) => {
  if (steps.some(({ uses }) => uses === 'ai.run'))
    throw new PublicActionError('Try AI steps from the device agent instead.', { code: 'validation' })
  const offer = await offerOf(user, machine)
  const definition: AutomationDefinition = {
    apiVersion: AUTOMATION_API_VERSION,
    kind: AUTOMATION_KIND,
    metadata: { name: 'Step trial' },
    spec: {
      inputs: [{ key: 'machine', type: targetMachineTypes[machine.target?.kind ?? 'device'], required: true }],
      steps: steps.map(({ uses, with: input }, index) => ({ id: `step-${index + 1}`, uses, with: input }))
    }
  }
  await assertDefinitionPermissions(user, definition, offer)
  return orchestratorAutomationsClient.runSteps(user.ownerUserId, {
    ...machine,
    steps,
    ...(user.tokenId && { apiTokenId: user.tokenId })
  })
}
