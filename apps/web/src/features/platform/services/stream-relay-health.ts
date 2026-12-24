import { contributionHealth } from './contribution-health'

/** The relay's health, or null where no relay is installed. */
export const streamRelayHealth = (services: object | undefined) => contributionHealth(services, 'stream-relay')
