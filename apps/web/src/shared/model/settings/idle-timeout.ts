import { runtimeSettingsLimits } from '@rebroid/core/contracts/settings-forms'

const secondsPerMinute = 60

/** The timeout that means "keep running until someone stops it". */
export const keepRunningSeconds = runtimeSettingsLimits.defaultInactivityTimeoutSeconds.min

/** The longest timeout, in the minutes people set it in. */
export const maxIdleMinutes = runtimeSettingsLimits.defaultInactivityTimeoutSeconds.max / secondsPerMinute

/** Seconds as minutes, with at most two decimals: a file or the API may hold a timeout that is not a whole minute. */
export const minutesFromSeconds = (seconds: number) => Number((seconds / secondsPerMinute).toFixed(2))

export const secondsFromMinutes = (minutes: number) => Math.round(minutes * secondsPerMinute)

/** The same for the text of a number field, where empty stays empty. */
export const minutesText = (seconds: string) => (seconds.trim() ? String(minutesFromSeconds(Number(seconds))) : '')

export const secondsText = (minutes: string) => (minutes.trim() ? String(secondsFromMinutes(Number(minutes))) : '')
