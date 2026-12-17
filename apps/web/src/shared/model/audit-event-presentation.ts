import englishAudit from '@/i18n/messages/en/audit.json'
import type { AuditEvent } from '@/shared/contracts/audit'

/**
 * Reads an `audit` namespace message such as `action.auth.login.success` or `value.failure`. Returns undefined when
 * the active language has no message for the key, so the label falls back to the generated English text.
 */
export type AuditMessages = (key: string) => string | undefined

type MessageTree = { readonly [key: string]: string | MessageTree }

/** A lookup over an `audit` message tree. Only string leaves count: a code that prefixes other codes has no message. */
export const auditMessageLookup =
  (tree: MessageTree): AuditMessages =>
  key => {
    let node: string | MessageTree | undefined = tree
    for (const part of key.split('.')) {
      if (typeof node !== 'object' || !Object.hasOwn(node, part)) return undefined
      node = node[part]
    }
    return typeof node === 'string' ? node : undefined
  }

/** The English messages, for server code and exports that stay in the source language. */
export const englishAuditMessages = auditMessageLookup(englishAudit)

const terms: Record<string, string> = {
  ai: 'AI',
  apk: 'APK',
  adb: 'ADB',
  ip: 'IP',
  mfa: 'MFA',
  totp: 'TOTP',
  url: 'URL'
}

const activityTerm = (value: string) =>
  value
    .split(/[._\s-]+/)
    .filter(Boolean)
    .map(word => {
      const term = word.toLowerCase()
      return Object.hasOwn(terms, term) ? terms[term] : term
    })
    .join(' ')

const generatedValueLabel = (value: string) => {
  const text = activityTerm(value)
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export const auditValueLabel = (value: string, messages: AuditMessages = englishAuditMessages) =>
  messages(`value.${value}`) ?? generatedValueLabel(value)

const actionObjects: Record<string, string> = {
  application: 'application',
  automation: 'workflow',
  'automation.trigger': 'trigger',
  'settings.ai_provider': 'AI provider',
  'settings.ai_provider_model': 'AI model',
  user: 'user',
  group: 'group',
  'docker.container': 'container',
  'docker.image': 'image',
  'docker.network': 'network',
  egress_gateway: 'egress gateway'
}

const actionVerbs = ['create', 'update', 'delete', 'start', 'stop', 'clone', 'remove']

/** The English label for an action code without a message. */
const generatedActionLabel = (action: string) => {
  const parts = action.split('.')
  const verb = parts.pop() ?? ''
  const scope = parts.join('.')
  const object = Object.hasOwn(actionObjects, scope) ? actionObjects[scope] : undefined
  if (object && actionVerbs.includes(verb)) {
    return `${generatedValueLabel(verb)} ${object}`
  }
  return generatedValueLabel(action)
}

export const auditActionLabel = (action: string, messages: AuditMessages = englishAuditMessages) =>
  messages(`action.${action}`) ?? generatedActionLabel(action)

const englishMessage = (messages: AuditMessages, key: string) => messages(key) ?? englishAuditMessages(key) ?? ''

/**
 * Who acted. A scheduled task reads "Scheduled task: <name>" and a change made on a host outside Rebroid reads
 * "Outside Rebroid", in the active language; an account shows its username, then its stored label.
 */
export const auditActorLabel = (event: AuditEvent, messages: AuditMessages = englishAuditMessages) => {
  if (event.actorKind === 'outside') return englishMessage(messages, 'actor.outside')
  if (event.actorKind === 'scheduled_task') {
    return englishMessage(messages, 'actor.scheduledTask').replace('{name}', event.actorLabel.trim())
  }
  return event.actorUsername || event.actorLabel.trim() || event.actorUserId || englishMessage(messages, 'actor.system')
}

export const auditTargetLabel = (event: AuditEvent, messages: AuditMessages = englishAuditMessages) => {
  const label = event.resourceLabel?.trim()
  if (label) return label
  if (event.resourceType) return auditValueLabel(event.resourceType, messages)
  if (event.resourceId) return event.resourceId
  return '—'
}

const messageKeys = (tree: MessageTree, path = ''): string[] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [`${path}${key}`] : messageKeys(value, `${path}${key}.`)
  )

const searchableActions = [
  ...new Set([
    ...messageKeys(englishAudit.action),
    ...Object.keys(actionObjects).flatMap(scope => actionVerbs.map(verb => `${scope}.${verb}`))
  ])
].map(action => ({ action, label: auditActionLabel(action).toLowerCase() }))

export const auditActionsMatchingSearch = (search: string) => {
  const text = search.trim().toLowerCase().replace(/\s+/g, ' ')
  return searchableActions.filter(item => item.label.includes(text)).map(item => item.action)
}

/** The parts of a next-intl `audit` translator the labels read. Method syntax keeps typed translators assignable. */
export interface AuditTranslator {
  has(key: string): boolean
  raw(key: string): unknown
}

/** Audit labels in the translator's language. */
export const auditMessagesFrom =
  (t: AuditTranslator): AuditMessages =>
  key => {
    if (!t.has(key)) return undefined
    const message = t.raw(key)
    return typeof message === 'string' ? message : undefined
  }
