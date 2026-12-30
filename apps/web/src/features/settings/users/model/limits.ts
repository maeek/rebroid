import { maxIdleMinutes, minutesFromSeconds, secondsFromMinutes } from '@/shared/model/settings/idle-timeout'
import { defaultUserQuota, type ResourceQuota } from '@/shared/permissions/permissions'
import type { ResourceLimitBounds } from '@/shared/contracts/system-resources'

export type LimitKey = keyof ResourceQuota

type Limit = {
  /** In the unit people set it in. */
  min: number
  max: number
  /** What one press of a button changes. */
  step: number
  whole?: boolean
  hostResource?: 'ram' | 'cpu'
  /** From the stored unit to the shown one, and back. */
  toShown: (stored: number) => number
  toStored: (shown: number) => number
}

const mbPerGib = 1024
const same = (value: number) => value
const round = (value: number) => Number(value.toFixed(2))

export const limits: Record<LimitKey, Limit> = {
  maxOpenApps: { min: 1, max: 20, step: 1, whole: true, toShown: same, toStored: same },
  maxSessionSeconds: {
    min: 1,
    max: maxIdleMinutes,
    step: 1,
    toShown: minutesFromSeconds,
    toStored: secondsFromMinutes
  },
  maxMemoryMb: {
    min: 0.13,
    max: 64,
    step: 0.5,
    hostResource: 'ram',
    toShown: stored => round(stored / mbPerGib),
    toStored: shown => Math.round(shown * mbPerGib)
  },
  maxCpuCpus: { min: 0.1, max: 64, step: 0.5, hostResource: 'cpu', toShown: round, toStored: same }
}

export const limitKeys = Object.keys(limits) as LimitKey[]

/** Each limit as it is typed, in the unit it is shown in. `null` is no limit. */
export type LimitDraft = Record<LimitKey, string | null>

const eachLimit = <Value>(valueOf: (key: LimitKey) => Value) =>
  Object.fromEntries(limitKeys.map(key => [key, valueOf(key)])) as Record<LimitKey, Value>

const shownText = (key: LimitKey, stored: number | null) =>
  stored === null ? null : String(limits[key].toShown(stored))

export const toLimitDraft = (quotas: ResourceQuota): LimitDraft => eachLimit(key => shownText(key, quotas[key]))

/** Reads a draft back. A limit that nobody edited keeps its exact value, which the shown one may have rounded. */
export const toQuotas = (draft: LimitDraft, saved: ResourceQuota): ResourceQuota =>
  eachLimit(key => {
    const text = draft[key]
    if (text === null) return null
    return text === shownText(key, saved[key]) ? saved[key] : limits[key].toStored(Number(text))
  })

/** What a limit starts from when it is turned on: the saved value, or that of the default group. */
export const startingLimit = (key: LimitKey, saved: ResourceQuota) =>
  shownText(key, saved[key] ?? defaultUserQuota[key])

export const limitRange = (key: LimitKey, bounds?: ResourceLimitBounds | null) => {
  const { min, max, hostResource, toShown } = limits[key]
  const host = hostResource && bounds ? bounds[key as 'maxMemoryMb' | 'maxCpuCpus'] : null
  return { min, max: host === null ? max : toShown(host) }
}

/** The limits that cannot be saved as they are typed. What is saved already is never one of them. */
export const limitProblems = (
  draft: LimitDraft,
  saved: ResourceQuota,
  bounds?: ResourceLimitBounds | null
): LimitKey[] =>
  limitKeys.filter(key => {
    const text = draft[key]
    if (text === null || text === shownText(key, saved[key])) return false
    const value = text.trim() === '' ? NaN : Number(text)
    const { min, max } = limitRange(key, bounds)
    return !(value >= min && value <= max) || (limits[key].whole === true && !Number.isInteger(value))
  })
