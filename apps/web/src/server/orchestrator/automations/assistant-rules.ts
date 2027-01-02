import { assistantIdsOf } from '@rebroid/core/access/assistant-mark'
import { isManagementStep } from '@rebroid/core/automation/management/action'
import { managementAction } from '@rebroid/core/automation/management/find-action'
import 'server-only'
import { forbiddenError } from '@/server/auth/permission-errors'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { readLimitsOfAssistant } from '@/server/persistence/assistants-repository'
import { withinAccess, type AssistantAccess } from '@/shared/model/settings/assistant-access'
import {
  isAssistantRule,
  ruleAllows,
  ruleOfTarget,
  rulesOfNoAccess,
  rulesOfStep,
  type AssistantRuleId
} from '@/shared/model/settings/assistant-rules'
import { wordsOfRule } from './rule-words'
import { assertWithinRunLimits } from './run-limits'
import type { WorkflowOfActor } from '@/server/auth/operation-actor'
import type { AssistantMark } from '@rebroid/core/access/assistant-mark'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'

/**
 * Who acts: the account, the AI assistants that act for it or that wrote or started the workflow that acts, and the run
 * whose management step it is.
 */
export type AssistantSubject = {
  ownerUserId: string
  assistant?: AssistantMark
  workflow?: Pick<WorkflowOfActor, 'trigger'>
}
type Step = Parameters<typeof rulesOfStep>[0]

/** Whether limits of assistants hold. People and API tokens have none. */
export const isAssistant = ({ assistant }: Pick<AssistantSubject, 'assistant'>) => assistant !== undefined

/** What holds for one assistant of the account: what the administrator allows, as far as it was given to the assistant. */
type LimitsOfAssistant = { name: string | null; access: AssistantAccess }

/** One that the account does not have may do nothing. */
const nothing: AssistantAccess = { assistantRules: rulesOfNoAccess, shell: 'off' }

/** The rules of the administrator, and what they leave each assistant that acts. */
export const limitsOf = ({ ownerUserId, assistant }: AssistantSubject) => {
  const administrator = readAccessRules()
  const assistants = (assistant === undefined ? [] : assistantIdsOf(assistant)).map((id): LimitsOfAssistant => {
    const found = readLimitsOfAssistant(ownerUserId, id)
    return { name: found?.name ?? null, access: found ? withinAccess(administrator, found.access) : nothing }
  })
  return { administrator, assistants }
}

/** Where people change what one assistant may do, and where administrators change what every one may at most. */
const limitsPlace = { own: 'Automations → MCP', administrator: 'Automations → MCP → Limit for all' } as const

export const whoLifts = (byAdministrator: boolean) =>
  byAdministrator
    ? `Administrators change this under ${limitsPlace.administrator}.`
    : `The owner of this assistant changes this in the console under ${limitsPlace.own}.`

/** How a refusal names an assistant. */
export const wordsOfAssistant = (name: string | null) => (name === null ? 'This assistant' : `The assistant “${name}”`)

/** The first of the rules that is off for one of the assistants, and whose limit that is. */
const blockedOf = (subject: AssistantSubject, needed: readonly AssistantRuleId[]) => {
  if (!isAssistant(subject) || needed.length === 0) return undefined
  const { administrator, assistants } = limitsOf(subject)
  for (const { name, access } of assistants) {
    const rule = needed.find(id => !ruleAllows(access.assistantRules, id))
    if (rule) return { rule, name, byAdministrator: !ruleAllows(administrator.assistantRules, rule) }
  }
  return undefined
}

const refuse = (subject: AssistantSubject, needed: readonly AssistantRuleId[]) => {
  if (subject.workflow) assertWithinRunLimits(subject.workflow.trigger, needed)
  const blocked = blockedOf(subject, needed)
  if (!blocked) return
  const { rule, name, byAdministrator } = blocked
  const what = wordsOfRule(rule)
  throw forbiddenError(
    [
      byAdministrator
        ? `The administrator does not let AI assistants ${what}.`
        : `${wordsOfAssistant(name)} may not ${what}.`,
      whoLifts(byAdministrator)
    ].join(' ')
  )
}

/** Answers for many rules, as a list of actions asks, after it read the limits once. */
export const rulesAllowedFor = (subject: AssistantSubject) => {
  const assistants = isAssistant(subject) ? limitsOf(subject).assistants : []
  return (rule: AssistantRuleId) => assistants.every(({ access }) => ruleAllows(access.assistantRules, rule))
}

export const assistantMay = (subject: AssistantSubject, rule: AssistantRuleId) => rulesAllowedFor(subject)(rule)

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
 * Holds an AI assistant to what the administrator and its owner allow. It covers every way that it has to do something,
 * so that nothing is possible in a workflow that is refused as a step. A management step of a run is held to the limits
 * for what started the run as well.
 */
export const assertAssistantMay = (subject: AssistantSubject, rule: AssistantRuleId) => refuse(subject, [rule])

export const assertAssistantTarget = (subject: AssistantSubject, on: WorkflowTargetOffer) =>
  refuse(subject, [ruleOfTarget(on)])

export const assertAssistantStep = (subject: AssistantSubject, step: Step, on: WorkflowTargetOffer | null) => {
  const needed = rulesOf(step, on)
  if (!needed) throw forbiddenError(`This release cannot do "${step.uses}".`)
  refuse(subject, needed)
}
