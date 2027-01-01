import {
  alertDestinationSchema,
  alertRuleSchema,
  alertSchema,
  saveAlertDestinationSchema,
  saveAlertRulesSchema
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
import { readAlertDestinations, readAlertRules, readAlerts } from '@/server/orchestrator/alerts/reads'
import { besidesPlatform, resource } from './operation'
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
        short: ['id', 'name', 'type', 'enabled', 'server', 'problem']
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
      body: z.strictObject({ name, enabled: z.boolean().default(true), target: secretTarget }),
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
  )
]
