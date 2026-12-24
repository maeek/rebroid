import type { ServiceHealth } from '@/shared/contracts/diagnostics'

const contributionKey = 'stream-relay'

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const isServiceHealth = (value: unknown): value is ServiceHealth =>
  isRecord(value) && typeof value.status === 'string' && typeof value.message === 'string'

/**
 * The relay's entry in the diagnostics, or the entry that stands for a contribution that could not be read. Null where
 * no relay is installed.
 */
export const streamRelayHealth = (services: object | undefined): ServiceHealth | null => {
  const contribution = isRecord(services) ? services[contributionKey] : undefined
  const entry = isRecord(contribution) && !isServiceHealth(contribution) ? contribution[contributionKey] : contribution
  return isServiceHealth(entry) ? entry : null
}
