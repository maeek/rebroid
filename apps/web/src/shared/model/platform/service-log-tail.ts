/** Lines the service log browser reads; the orchestrator accepts up to this many per read. */
export const maxServiceLogTail = 10_000

export const defaultServiceLogTail = 500

/** A typed line count as a whole number within the read limit, or null when it is not a number. */
export const readServiceLogTail = (value: string | number): number | null => {
  const parsed = typeof value === 'number' ? value : Number(value.trim() || Number.NaN)
  if (!Number.isFinite(parsed)) return null
  return Math.min(maxServiceLogTail, Math.max(1, Math.round(parsed)))
}
