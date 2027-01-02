'use server'

import { z } from 'zod'
import { serverAction } from '@/server/actions/server-action'
import { forbiddenError } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import {
  assertAutomationPermission,
  recordAutomationAudit,
  requireWorkflowManager
} from '@/server/orchestrator/automations/action-helpers'
import { missingRight } from '@/server/public-api/action-access'
import { runNamedAction } from '@/server/public-api/run-operation'
import { managementSteps } from '@/server/public-api/steps/management-steps'
import { outputsOfResult } from '@/server/public-api/steps/step-outputs'
import { operationInputOf } from '@/server/public-api/steps/to-operation'
import { readAll } from './read-all'

const patienceMs = 60_000
/** Enough to see what the entries of a list look like. */
const shownEntries = 20

const shortened = (outputs: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(outputs).map(([key, value]) => [key, Array.isArray(value) ? value.slice(0, shownEntries) : value])
  )

/**
 * Does one management step of the workflow editor for the person who edits, as its page would. It takes only values
 * that are written in the step, and it does not wait for work that goes on in the background.
 */
export const tryManagementStepAction = serverAction({
  access: async () => {
    const user = await requireWorkflowManager()
    assertAutomationPermission(user, 'automations:run')
    return user
  },
  input: z.strictObject({ uses: z.string().max(200), with: z.record(z.string(), z.unknown()) }),
  failure: 'The step could not be tried.',
  run: async ({ uses, with: given }, user) => {
    const step = managementSteps.get(uses)
    if (!step) throw new PublicActionError(`This release cannot do "${uses}".`, { code: 'validation', status: 400 })
    const { action, facts, createdKind, onlyInRun } = step
    if (onlyInRun)
      throw new PublicActionError(`"${uses}" only runs in a workflow.`, { code: 'validation', status: 400 })
    const actor = {
      ownerUserId: user.ownerUserId,
      groupIds: user.groupIds,
      isPlatformAdmin: user.isPlatformAdmin,
      permissions: user.permissions,
      quotas: user.quotas
    }
    if (missingRight(actor, action)) throw forbiddenError(`Your account may not use "${uses}".`)
    const input = operationInputOf(step, given)
    const answer = facts.reads
      ? await readAll(action, input, actor, AbortSignal.timeout(patienceMs))
      : await runNamedAction(action, input, actor)
    const { outputs } = outputsOfResult(action, createdKind, answer, input.params)
    if (!facts.reads) recordAutomationAudit(user.ownerUserId, 'automation.step.run', uses, 'Step trial', { uses })
    const list = Object.values(outputs).find(Array.isArray)
    return { outputs: shortened(outputs), found: facts.reads && list ? list.length : undefined }
  }
})
