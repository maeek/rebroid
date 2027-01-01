import type { Path } from './management-schema'
import type { ManagementText } from './management-text'

type Unit =
  | 'gib'
  | 'mib'
  | 'gb'
  | 'kib'
  | 'kibs'
  | 'mibs'
  | 'mbps'
  | 'cpus'
  | 'seconds'
  | 'minutes'
  | 'days'
  | 'microseconds'
  | 'bytesSec'
/** How a number is shown: its unit, and how many of the stored ones make one of them. */
export type Amount = { unit: Unit; scale: number; step?: number }

const gibFromMib: Amount = { unit: 'gib', scale: 1024, step: 0.5 }
const gibFromBytes: Amount = { unit: 'gib', scale: 2 ** 30, step: 1 }
const gibFromKib: Amount = { unit: 'gib', scale: 2 ** 20, step: 0.5 }
const minutes: Amount = { unit: 'minutes', scale: 60, step: 5 }
const days: Amount = { unit: 'days', scale: 1, step: 1 }
const periods: Amount = { unit: 'microseconds', scale: 1, step: 1000 }

/** People read memory in GiB and idle times in minutes, whatever the operation takes. */
const amounts: Readonly<Record<string, Amount>> = {
  memoryLimitMb: gibFromMib,
  memoryMb: gibFromMib,
  memoryMib: gibFromMib,
  memoryMiB: gibFromMib,
  maxMemoryMb: gibFromMib,
  memoryBytes: gibFromBytes,
  sizeBytes: gibFromBytes,
  bytes: gibFromBytes,
  hardLimitKib: gibFromKib,
  softLimitKib: gibFromKib,
  swapHardLimitKib: gibFromKib,
  minGuaranteeKib: gibFromKib,
  nanoCpus: { unit: 'cpus', scale: 1e9, step: 0.5 },
  cpuLimitCpus: { unit: 'cpus', scale: 1, step: 0.5 },
  maxCpuCpus: { unit: 'cpus', scale: 1, step: 0.5 },
  inactivityTimeoutSeconds: minutes,
  defaultInactivityTimeoutSeconds: minutes,
  maxSessionSeconds: minutes,
  idleMinutes: { unit: 'minutes', scale: 1, step: 5 },
  minutes: { unit: 'minutes', scale: 1, step: 5 },
  days,
  retentionDays: days,
  auditRetentionDays: days,
  sizeGiB: { unit: 'gib', scale: 1, step: 1 },
  minimumFreeGb: { unit: 'gb', scale: 1, step: 1 },
  bandwidthMiBs: { unit: 'mibs', scale: 1, step: 10 },
  average: { unit: 'kibs', scale: 1, step: 100 },
  peak: { unit: 'kibs', scale: 1, step: 100 },
  floor: { unit: 'kibs', scale: 1, step: 100 },
  burst: { unit: 'kib', scale: 1, step: 100 },
  defaultViewerBitrateMbps: { unit: 'mbps', scale: 1, step: 1 },
  maxApkUploadSizeMb: { unit: 'mib', scale: 1, step: 50 },
  appListRefreshIntervalSeconds: { unit: 'seconds', scale: 1, step: 1 },
  memoryStatsPeriod: { unit: 'seconds', scale: 1, step: 1 }
}

export const amountOf = (path: Path): Amount | undefined => {
  const leaf = path.at(-1) ?? ''
  if (Object.hasOwn(amounts, leaf)) return amounts[leaf]
  if (/(?:Period|Quota)$/i.test(leaf)) return periods
  return leaf.endsWith('BytesSec') ? { unit: 'bytesSec', scale: 1, step: 1 } : undefined
}

/** A number that is no amount: it turns something off for good. */
const neverValues: Readonly<Record<string, number>> = {
  inactivityTimeoutSeconds: -1,
  defaultInactivityTimeoutSeconds: -1,
  idleMinutes: 0
}

export const neverValueOf = (uses: string, path: Path): number | undefined => {
  const leaf = path.at(-1) ?? ''
  if (uses === 'rebroid.workspace.setIdleLimit' && leaf === 'minutes') return 0
  return Object.hasOwn(neverValues, leaf) ? neverValues[leaf] : undefined
}

/** What a field can say instead of an amount or a text, each with its words. */
export const specialValues = (uses: string, path: Path, nullable: boolean, text: ManagementText) => {
  const never = neverValueOf(uses, path)
  return [
    ...(nullable ? [{ value: null, label: text.none(uses, path) }] : []),
    ...(never === undefined ? [] : [{ value: never, label: text.none(uses, ['never']) }])
  ]
}

export const shownAmount = (value: number, { scale }: Amount) => Number((value / scale).toFixed(3))
