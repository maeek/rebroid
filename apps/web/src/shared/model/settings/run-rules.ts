import {
  assistantAreas,
  assistantRule,
  assistantRuleIds,
  ruleAllows,
  storedRules,
  type AssistantArea,
  type AssistantAreaId,
  type AssistantRuleId,
  type AssistantRules
} from './assistant-rules'

/**
 * What an administrator lets the management steps of a run do that nobody started by hand. It has the rules of the
 * assistants, and holds besides what the account of the workflow may do.
 */
export type RunLimits = { scheduleRules: AssistantRules; webhookRules: AssistantRules }

const rulesWhere = (isOn: (id: AssistantRuleId, area: AssistantAreaId) => boolean) =>
  Object.fromEntries(
    assistantAreas.flatMap(({ id: area, rules }) => rules.map(({ id }) => [id, isOn(id, area)]))
  ) as AssistantRules

/** What a schedule may do at first in the areas that reach beyond the machines of one person. */
const sharedOnSchedule: readonly AssistantRuleId[] = [
  'docker.read',
  'docker.power',
  'host.read',
  'host.reconnect',
  'admin.read',
  'admin.backup',
  'admin.maintenance',
  'admin.deleteBackup'
]
const sharedAreas: readonly AssistantAreaId[] = ['docker', 'host', 'admin']

/** A delivery could use these to save something that runs again without it. */
const outlivesDelivery: readonly AssistantRuleId[] = ['workflow.write', 'workflow.triggers', 'workflow.delete']

/** What no webhook can do, whatever the limits say: anybody with its address starts the run. */
export const neverFromWebhook = (id: AssistantRuleId) =>
  Boolean(assistantRule(id).administrator) || outlivesDelivery.includes(id)

/** What only assistants and native steps do, which a run has no limit for. No management step has one of these rules. */
const withoutStep: readonly AssistantRuleId[] = [
  'screen.see',
  'screen.input',
  'screen.clipboard',
  'android.removeApps',
  'phones.readLog',
  'phones.apps',
  'phones.files',
  'phones.removeApps',
  'phones.deleteFiles',
  'apk.upload',
  'workflow.run',
  'workflow.write',
  'ai.use'
]

/** The rules that limit the runs of a trigger, by area. What no run of it can ever do is left out. */
export const limitAreasOf = (trigger: 'schedule' | 'webhook'): readonly AssistantArea[] =>
  assistantAreas.flatMap(area => {
    const [first, ...others] = area.rules.filter(
      ({ id }) => !withoutStep.includes(id) && !(trigger === 'webhook' && neverFromWebhook(id))
    )
    return first ? [{ ...area, rules: [first, ...others] as const }] : []
  })

export const defaultRunLimits: RunLimits = {
  scheduleRules: rulesWhere((id, area) => !sharedAreas.includes(area) || sharedOnSchedule.includes(id)),
  webhookRules: rulesWhere(id => !neverFromWebhook(id))
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** What the limits for webhooks are, without what they could never open. */
export const withoutWebhookBans = (rules: AssistantRules): AssistantRules => ({
  ...rules,
  ...Object.fromEntries(assistantRuleIds.filter(neverFromWebhook).map(id => [id, false]))
})

export const normalizeRunLimits = (stored: { scheduleRules?: unknown; webhookRules?: unknown }): RunLimits => {
  const read = (value: unknown, defaults: AssistantRules) => (isRecord(value) ? storedRules(value, defaults) : defaults)
  return {
    scheduleRules: read(stored.scheduleRules, defaultRunLimits.scheduleRules),
    webhookRules: withoutWebhookBans(read(stored.webhookRules, defaultRunLimits.webhookRules))
  }
}

/** The first of the rules that a run may not use because of what started it. By hand there is no limit. */
export const beyondLimits = (
  limits: RunLimits,
  trigger: 'manual' | 'api' | 'schedule' | 'webhook',
  needed: readonly AssistantRuleId[]
) => {
  if (trigger === 'schedule') return needed.find(id => !ruleAllows(limits.scheduleRules, id))
  if (trigger === 'webhook') return needed.find(id => neverFromWebhook(id) || !ruleAllows(limits.webhookRules, id))
  return undefined
}
