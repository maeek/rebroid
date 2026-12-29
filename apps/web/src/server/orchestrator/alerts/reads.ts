import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorAlertsClient as client } from './client'

/** The reads of the alert pages. Every one is for administrators. */

export const readAlerts = async () => {
  await requireAdmin('api')
  return client.list()
}

export const readOpenAlerts = async () => {
  await requireAdmin('api')
  return client.open()
}

/** Everything the three sections show, so that switching between them waits for nothing. */
export const readAlertPages = async () => {
  await requireAdmin()
  const [alerts, { rules }, { destinations }] = await Promise.all([
    client.list(),
    client.rules(),
    client.destinations()
  ])
  return { alerts, rules, destinations }
}
