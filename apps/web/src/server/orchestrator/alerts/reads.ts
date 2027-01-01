import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { orchestratorAlertsClient as client } from './client'

/** The reads of the alert pages. Every one is for administrators. */

export const readAlerts = async () => {
  await requireActingAdmin('api')
  return client.list()
}

export const readOpenAlerts = async () => {
  await requireActingAdmin('api')
  return client.open()
}

export const readAlertRules = async () => {
  await requireActingAdmin('api')
  return (await client.rules()).rules
}

/** Where messages go, without the secret part of each address. */
export const readAlertDestinations = async () => {
  await requireActingAdmin('api')
  return (await client.destinations()).destinations
}

/** Everything the three sections show, so that switching between them waits for nothing. */
export const readAlertPages = async () => {
  await requireActingAdmin()
  const [alerts, { rules }, { destinations }] = await Promise.all([
    client.list(),
    client.rules(),
    client.destinations()
  ])
  return { alerts, rules, destinations }
}
