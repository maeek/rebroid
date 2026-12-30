import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { actionsOfStep, type AssistantAction } from '@/shared/model/settings/assistant-actions'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

type Scopes = readonly ApiTokenScope[] | undefined
type Step = Parameters<typeof actionsOfStep>[0]

/** How a refusal names an action to the assistant. */
const words: Record<AssistantAction, string> = {
  startMachines: 'start machines',
  stopMachines: 'stop, restart or pause machines',
  takeSnapshots: 'take snapshots',
  restoreSnapshots: 'revert to or delete snapshots',
  changeApps: 'install, remove or clear apps',
  useFiles: 'use the files of Android devices',
  changeNetwork: 'change the network access of devices',
  runWorkflows: 'run or schedule saved workflows',
  saveWorkflows: 'save or delete workflows',
  useAiProviders: 'use the AI providers of Rebroid'
}

/** The first of the actions that the administrator keeps from assistants. People and other tokens have no such rules. */
const blockedOf = (scopes: Scopes, actions: readonly AssistantAction[]) => {
  if (!scopes?.includes('machines:control') || actions.length === 0) return undefined
  const { assistantActions } = readAccessRules()
  return actions.find(action => !assistantActions[action])
}

const refuse = (scopes: Scopes, actions: readonly AssistantAction[]) => {
  const blocked = blockedOf(scopes, actions)
  if (blocked)
    throw new PublicActionError(`The administrator does not let AI assistants ${words[blocked]}.`, {
      code: 'forbidden',
      status: 403
    })
}

export const assistantMay = (scopes: Scopes, action: AssistantAction) => !blockedOf(scopes, [action])

/** For a list of the steps that an assistant may use. */
export const assistantMayUseStep = (scopes: Scopes, uses: string) =>
  !blockedOf(scopes, actionsOfStep({ uses, with: {} }))

/**
 * Holds a token that controls machines, as an AI assistant does, to what the administrator allows. It covers every way
 * such a token has to do it, so that nothing is possible in a workflow that is refused as a step.
 */
export const assertAssistantMay = (scopes: Scopes, action: AssistantAction) => refuse(scopes, [action])

export const assertAssistantStep = (scopes: Scopes, step: Step) => refuse(scopes, actionsOfStep(step))
