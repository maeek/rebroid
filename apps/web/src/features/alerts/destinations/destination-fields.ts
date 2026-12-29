import {
  alertLimits,
  alertTopicPattern,
  isAlertUrl,
  telegramChatPattern,
  telegramTokenPattern
} from '@rebroid/core/contracts/alert-values'
import type { AlertDestinationType, AlertTarget } from '@/shared/contracts/alerts'

export type TargetFieldName = 'server' | 'topic' | 'token' | 'url' | 'botToken' | 'chatId' | 'authorization'
export type TargetValues = Record<TargetFieldName, string>

type TargetField = {
  name: TargetFieldName
  maxLength: number
  /** Shown as dots. */
  secret?: boolean
  optional?: boolean
  /** An example, the same in every language. */
  placeholder?: string
  valid: (value: string) => boolean
}

const isSecureUrl = (value: string) => isAlertUrl(value) && value.startsWith('https://')
const anything = () => true

const chatUrl = (placeholder: string): TargetField[] => [
  { name: 'url', maxLength: alertLimits.url, placeholder, valid: isSecureUrl }
]

/** What a person enters for each kind of destination. */
export const targetFields: Readonly<Record<AlertDestinationType, readonly TargetField[]>> = {
  ntfy: [
    { name: 'server', maxLength: alertLimits.url, placeholder: 'https://ntfy.sh', valid: isAlertUrl },
    {
      name: 'topic',
      maxLength: alertLimits.topic,
      placeholder: 'rebroid-alerts',
      valid: value => alertTopicPattern.test(value)
    },
    { name: 'token', maxLength: alertLimits.token, secret: true, optional: true, valid: anything }
  ],
  discord: chatUrl('https://discord.com/api/webhooks/…'),
  slack: chatUrl('https://hooks.slack.com/services/…'),
  telegram: [
    {
      name: 'botToken',
      maxLength: alertLimits.token,
      secret: true,
      valid: value => telegramTokenPattern.test(value)
    },
    {
      name: 'chatId',
      maxLength: alertLimits.chatId,
      placeholder: '123456789',
      valid: value => telegramChatPattern.test(value)
    }
  ],
  webhook: [
    { name: 'url', maxLength: alertLimits.url, placeholder: 'https://example.com/alerts', valid: isAlertUrl },
    {
      name: 'authorization',
      maxLength: alertLimits.token,
      secret: true,
      optional: true,
      placeholder: 'Bearer …',
      valid: value => /^[\x20-\x7e]*$/.test(value)
    }
  ]
}

export const emptyTarget: TargetValues = {
  server: 'https://ntfy.sh',
  topic: '',
  token: '',
  url: '',
  botToken: '',
  chatId: '',
  authorization: ''
}

/** The fields that do not hold what they should. */
export const invalidTargetFields = (type: AlertDestinationType, values: TargetValues) =>
  targetFields[type].filter(({ name, optional, valid }) => {
    const value = values[name].trim()
    return value === '' ? !optional : !valid(value)
  })

export const targetOf = (type: AlertDestinationType, values: TargetValues): AlertTarget =>
  ({
    type,
    ...Object.fromEntries(targetFields[type].map(({ name }) => [name, values[name].trim()]))
  }) as AlertTarget
