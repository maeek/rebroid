import {
  alertDestinationSchema,
  alertDestinationsSchema,
  alertRulesSchema,
  alertsSchema,
  openAlertsSchema,
  type SaveAlertRules
} from '@rebroid/core/contracts/alerts'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, request, requestVoid } from '../request'
import type { RequestAlertMessage, SaveAlertDestination } from '@/shared/contracts/alerts'

const root = '/platform/alerts'
const destination = (id: string) => `${root}/destinations/${encodePathSegment(id)}`

export const orchestratorAlertsClient = {
  list: () => request(root, undefined, alertsSchema),
  open: (signal?: AbortSignal) => request(`${root}/open`, { signal }, openAlertsSchema),
  rules: () => request(`${root}/rules`, undefined, alertRulesSchema),
  saveRules: (input: SaveAlertRules) => jsonRequest(`${root}/rules`, 'PUT', input, alertRulesSchema),
  destinations: () => request(`${root}/destinations`, undefined, alertDestinationsSchema),
  createDestination: (input: SaveAlertDestination) =>
    jsonRequest(`${root}/destinations`, 'POST', input, alertDestinationSchema),
  updateDestination: (id: string, input: SaveAlertDestination) =>
    jsonRequest(destination(id), 'PUT', input, alertDestinationSchema),
  removeDestination: (id: string) => requestVoid(destination(id), { method: 'DELETE' }),
  testDestination: (id: string) => emptyRequest(`${destination(id)}/test`, alertDestinationSchema, { method: 'POST' }),
  sendMessage: (id: string, input: RequestAlertMessage) =>
    jsonRequest(`${destination(id)}/messages`, 'POST', input, alertDestinationSchema)
}
