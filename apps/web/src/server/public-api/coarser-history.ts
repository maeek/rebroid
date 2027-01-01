import 'server-only'
import { z } from 'zod'

/** For measurements over time, which are as fine as a graph of the console needs them. */
export const pointsQuery = z.coerce
  .number()
  .int()
  .min(1)
  .max(300)
  .default(60)
  .describe('How many parts to divide the range into at most. Each value is the average of its part.')

type Series = Record<string, (number | null)[]>
type Measured = { from: string; to: string; bucketSeconds: number; at: number[] }

const averageOf = (values: readonly (number | null)[]) => {
  const known = values.filter(value => value !== null)
  if (known.length === 0) return null
  const average = known.reduce((sum, value) => sum + value, 0) / known.length
  return Number(average.toFixed(average >= 100 ? 0 : 2))
}

/** Joins neighbouring points until at most `points` are left. Times without a measurement stay out. */
export const coarserHistory = <Values extends Series, Metrics extends Measured & { history: Values }>(
  metrics: Metrics,
  points: number
) => {
  const start = Date.parse(metrics.from) / 1_000
  const length = Date.parse(metrics.to) / 1_000 - start
  const bucketSeconds = metrics.bucketSeconds * Math.max(1, Math.ceil(length / metrics.bucketSeconds / points))
  if (bucketSeconds === metrics.bucketSeconds) return metrics
  const parts = Map.groupBy(metrics.at.keys(), index => Math.floor((metrics.at[index] - start) / bucketSeconds))
  const joined = (values: (number | null)[]) =>
    Array.from(parts.values(), indexes => averageOf(indexes.map(index => values[index])))
  return {
    ...metrics,
    bucketSeconds,
    at: Array.from(parts.keys(), part => start + part * bucketSeconds),
    history: Object.fromEntries(Object.entries(metrics.history).map(([name, values]) => [name, joined(values)]))
  }
}
