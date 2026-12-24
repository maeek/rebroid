import type { ServiceHealth } from '@/shared/contracts/diagnostics'

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const isServiceHealth = (value: unknown): value is ServiceHealth =>
  isRecord(value) && typeof value.status === 'string' && typeof value.message === 'string'

/**
 * The single entry an optional backend reports under its own key in the diagnostics, or the entry that stands for one
 * that could not be read. Null where nothing is reported.
 */
export const contributionHealth = (services: object | null | undefined, key: string): ServiceHealth | null => {
  const contribution = isRecord(services) ? services[key] : undefined
  const entry = isRecord(contribution) && !isServiceHealth(contribution) ? contribution[key] : contribution
  return isServiceHealth(entry) ? entry : null
}
