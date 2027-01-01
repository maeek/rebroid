import { messageLimits } from '@rebroid/core/contracts/alert-values'
import {
  alertDestinationSchema,
  alertRuleSchema,
  alertSchema,
  saveAlertDestinationSchema,
  saveAlertRulesSchema,
  sendAlertMessageSchema
} from '@rebroid/core/contracts/alerts'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteQuery } from '@/server/http/route-input'
import {
  deleteAlertDestinationAction,
  saveAlertDestinationAction,
  saveAlertRulesAction,
  testAlertDestinationAction
} from '@/server/orchestrator/alerts/actions'
import { readMessageDestinations, sendMessage } from '@/server/orchestrator/alerts/messages'
import { readAlertDestinations, readAlertRules, readAlerts } from '@/server/orchestrator/alerts/reads'
import { besidesPlatform, resource, scopedMethod } from './operation'
import { done, doneAfter, resultOf } from './virtual-machine-view'

const alertView = z.object(alertSchema.shape)
const ruleView = z.object(alertRuleSchema.shape)
const destinationView = z.object(alertDestinationSchema.shape)
const alertQuery = z.object({
  ended: z.coerce
    .number()
    .int()
    .min(0)
    .max(200)
    .default(20)
    .describe('How many of the alerts that ended to list, the latest first.')
})

const { name, target } = saveAlertDestinationSchema.shape
const secretTarget = target.unwrap().describe('Where messages go. No answer shows it again.')

const openToAll = z
  .boolean()
  .describe(
    'Whether the workflows and tokens of every account can send messages here, not only those of administrators.'
  )
const messagesTo = z.object({ id: z.string(), name: z.string(), type: destinationView.shape.type })
const { title, text } = sendAlertMessageSchema.shape

const platform = resource('platform:read', 'platform:write', besidesPlatform)

export const alertOperations = [
  platform.get(
    '/platform/alerts',
    'List alerts',
    {
      assistant: {
        rule: 'admin.read',
        name: 'alert.list',
        short: [
          'open.kind',
          'open.hostName',
          'open.target',
          'open.reason',
          'open.value',
          'open.limit',
          'open.startedAt',
          'ended.kind',
          'ended.hostName',
          'ended.target',
          'ended.startedAt',
          'ended.endedAt'
        ]
      },
      description: 'Alerts about hosts and containers. An alert ends by itself when its cause is gone.',
      query: alertQuery,
      response: z.object({ open: z.array(alertView), ended: z.array(alertView) })
    },
    async ({ url }) => {
      const query = parseRouteQuery(url, alertQuery, 'List between 0 and 200 alerts that ended.')
      const { open, ended } = await readAlerts()
      return { open, ended: ended.slice(0, query.ended) }
    }
  ),
  platform.get(
    '/platform/alerts/rules',
    'Read the alert rules',
    {
      assistant: { rule: 'admin.read', name: 'alert.getRules', short: ['kind', 'enabled', 'limit', 'minutes'] },
      response: z.array(ruleView)
    },
    () => readAlertRules()
  ),
  platform.patch(
    '/platform/alerts/rules',
    'Change alert rules',
    {
      assistant: { rule: 'admin.settings', name: 'alert.updateRules' },
      body: z.strictObject(saveAlertRulesSchema.shape),
      response: z.array(ruleView)
    },
    (_, { rules }) => resultOf(saveAlertRulesAction(rules))
  ),
  platform.get(
    '/platform/alerts/destinations',
    'List where alerts are sent',
    {
      assistant: {
        rule: 'admin.read',
        name: 'alertDestination.list',
        short: ['id', 'name', 'type', 'enabled', 'openToAll', 'server', 'problem']
      },
      response: z.array(destinationView)
    },
    () => readAlertDestinations()
  ),
  platform.post(
    '/platform/alerts/destinations',
    'Add a destination for alerts',
    {
      assistant: { rule: 'admin.settings', name: 'alertDestination.create' },
      body: z.strictObject({
        name,
        enabled: z.boolean().default(true),
        openToAll: openToAll.default(false),
        target: secretTarget
      }),
      response: destinationView,
      status: 201
    },
    (_, body) => resultOf(saveAlertDestinationAction({ id: null, ...body }))
  ),
  platform.patch(
    '/platform/alerts/destinations/{id}',
    'Change a destination for alerts',
    {
      assistant: { rule: 'admin.settings', name: 'alertDestination.update' },
      body: z.strictObject({
        name: name.optional(),
        enabled: z.boolean().optional(),
        openToAll: openToAll.optional(),
        target: secretTarget.optional()
      }),
      response: destinationView
    },
    async ({ params: { id } }, body) => {
      const saved = (await readAlertDestinations()).find(destination => destination.id === id)
      if (!saved) throw new PublicActionError('The destination no longer exists.', { code: 'not_found', status: 404 })
      return resultOf(saveAlertDestinationAction({ id, name: saved.name, enabled: saved.enabled, ...body }))
    }
  ),
  platform.post(
    '/platform/alerts/destinations/{id}/test',
    'Send a test message to a destination for alerts',
    {
      assistant: { rule: 'admin.settings', name: 'alertDestination.test' },
      description: 'The problem in the answer says why the message did not arrive. It is null when it did.',
      response: destinationView
    },
    ({ params }) => resultOf(testAlertDestinationAction(params.id))
  ),
  platform.delete(
    '/platform/alerts/destinations/{id}',
    'Delete a destination for alerts',
    { assistant: { rule: 'admin.delete', name: 'alertDestination.delete', losesData: true }, response: done },
    ({ params }) => doneAfter(deleteAlertDestinationAction(params.id))
  ),
  scopedMethod('GET', 'notifications:send')(
    '/notification-destinations',
    'List where your account can send messages',
    {
      assistant: { rule: 'notification.send', name: 'notification.listDestinations', short: ['id', 'name', 'type'] },
      description:
        'Administrators manage these destinations for alerts. Other accounts see those that are open to all.',
      response: z.array(messagesTo)
    },
    () => readMessageDestinations()
  ),
  scopedMethod('POST', 'notifications:send')(
    '/notification-destinations/{id}/messages',
    'Send a message to a destination',
    {
      assistant: { rule: 'notification.send', name: 'notification.send' },
      description:
        'Arrives on a phone or in a chat, depending on the destination. About 1,900 characters fit, and the rest is cut off. ' +
        `An account can send ${messageLimits.perAccount} messages to a destination in ${messageLimits.minutes} minutes, of which ${messageLimits.perSource} with one token or one step of a workflow.`,
      body: z.strictObject({
        text: text.describe('Plain text.'),
        title: title.describe('The first line, or the title of a push message.')
      }),
      response: messagesTo
    },
    ({ params }, message) => sendMessage(params.id, message)
  )
]
