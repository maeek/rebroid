import { isManagementStep } from '@rebroid/core/automation/management/action'
import { managementAction } from '@rebroid/core/automation/management/find-action'
import 'server-only'
import { forbiddenError } from '@/server/auth/permission-errors'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { readOwnAssistantLimits } from '@/server/persistence/own-assistant-limits-repository'
import {
  isAssistantRule,
  ruleAllows,
  ruleOfTarget,
  rulesOfStep,
  type AssistantRuleId
} from '@/shared/model/settings/assistant-rules'
import { withinLimits } from '@/shared/model/settings/own-assistant-limits'
import { wordsOfRule } from './rule-words'
import { assertWithinRunLimits } from './run-limits'
import type { WorkflowOfActor } from '@/server/auth/operation-actor'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'

/**
 * Who acts: the account, whose own limits hold for its assistants, what its token may do, whether an assistant wrote or
 * started the workflow that acts, and the run whose management step it is.
 */
export type AssistantSubject = {
  ownerUserId: string
  scopes?: readonly ApiTokenScope[]
  assistant?: true
  workflow?: Pick<WorkflowOfActor, 'trigger'>
}
type Step = Parameters<typeof rulesOfStep>[0]

/** Whether a token is one of an assistant. */
export const isAssistantToken = (scopes: AssistantSubject['scopes']) => Boolean(scopes?.includes('machines:control'))

/** Whether the rules for assistants hold. People and other tokens have no such rules. */
export const isAssistant = ({ scopes, assistant }: Pick<AssistantSubject, 'scopes' | 'assistant'>) =>
  assistant === true || isAssistantToken(scopes)

/** The rules of the administrator, and what the person's own limits leave of them. */
export const rulesForAssistantsOf = ({ ownerUserId }: AssistantSubject) => {
  const administrator = readAccessRules()
  return { administrator, effective: withinLimits(administrator, readOwnAssistantLimits(ownerUserId)) }
}

/** Where both kinds of limits are changed. */
export const limitsPlace = 'Automations → MCP → Tool access'

/** The first of the rules that is off for the assistants of this person, and whose limit that is. */
const blockedOf = (subject: AssistantSubject, needed: readonly AssistantRuleId[]) => {
  if (!isAssistant(subject)) return undefined
  const { administrator, effective } = rulesForAssistantsOf(subject)
  const rule = needed.find(id => !ruleAllows(effective.assistantRules, id))
  return rule && { rule, byAdministrator: !ruleAllows(administrator.assistantRules, rule) }
}

const refuse = (subject: AssistantSubject, needed: readonly AssistantRuleId[]) => {
  if (subject.workflow) assertWithinRunLimits(subject.workflow.trigger, needed)
  const blocked = blockedOf(subject, needed)
  if (!blocked) return
  const { rule, byAdministrator } = blocked
  const what = wordsOfRule(rule)
  throw forbiddenError(
    byAdministrator
      ? `The administrator does not let AI assistants ${what}. Administrators change this under ${limitsPlace}.`
      : `Your own limits do not let your AI assistants ${what}. You change them in the console under ${limitsPlace}.`
  )
}

export const assistantMay = (subject: AssistantSubject, rule: AssistantRuleId) => !blockedOf(subject, [rule])

/** Undefined for a management step that this release does not have, which is then refused. */
const rulesOf = (step: Step, on: WorkflowTargetOffer | null) => {
  if (!isManagementStep(step.uses)) return rulesOfStep(step, on)
  const rule = managementAction(step.uses)?.rule
  return rule !== undefined && isAssistantRule(rule) ? [rule] : undefined
}

/** For a list of the steps that an assistant may use on a kind of machine, or without one. */
export const assistantMayUseStep = (subject: AssistantSubject, uses: string, on: WorkflowTargetOffer | null) => {
  const needed = rulesOf({ uses, with: {} }, on)
  return needed !== undefined && !blockedOf(subject, needed)
}

/** Whether an assistant may see and use machines of a kind at all. */
export const assistantMayUseTarget = (subject: AssistantSubject, on: WorkflowTargetOffer) =>
  !blockedOf(subject, [ruleOfTarget(on)])

/**
 * Holds a token that controls machines, as an AI assistant does, to what the administrator and its owner allow. It
 * covers every way such a token has to do it, so that nothing is possible in a workflow or over the public API that is
 * refused as a step. A management step of a run is held to the limits for what started the run as well.
 */
export const assertAssistantMay = (subject: AssistantSubject, rule: AssistantRuleId) => refuse(subject, [rule])

export const assertAssistantTarget = (subject: AssistantSubject, on: WorkflowTargetOffer) =>
  refuse(subject, [ruleOfTarget(on)])

export const assertAssistantStep = (subject: AssistantSubject, step: Step, on: WorkflowTargetOffer | null) => {
  const needed = rulesOf(step, on)
  if (!needed) throw forbiddenError(`This release cannot do "${step.uses}".`)
  refuse(subject, needed)
}
