import { redroidImageOf } from '@rebroid/core/android/redroid-runtime'
import { keepRunningSeconds } from '@/shared/model/settings/idle-timeout'
import { starterImages, type StarterImageId } from '@/shared/model/setup/starter-images'
import type { UsageSetupOptionId } from '@/shared/contracts/feature-flags'
import type { FinishSetupInput, SetupSettingsFacts } from '@/shared/contracts/first-setup'

/** What the settings step holds until it is saved. */
export type SetupSettingsDraft = {
  renderDevice: string | null
  inactivityTimeoutSeconds: number
  downloadImage: boolean
  connectPhones: boolean
  images: StarterImageId[]
  checkReleases: boolean
  checkImages: boolean
}

/** What is saved now, so that **Finish setup** is right without a look at the page. */
export const initialSettingsDraft = ({ android, checks }: SetupSettingsFacts): SetupSettingsDraft => ({
  renderDevice: android.renderDevice,
  inactivityTimeoutSeconds: android.inactivityTimeoutSeconds,
  downloadImage: true,
  connectPhones: false,
  images: starterImages.filter(({ chosen }) => chosen).map(({ id }) => id),
  checkReleases: checks.releases,
  checkImages: checks.images
})

/** Only what belongs to a chosen feature is sent. */
export const finishRequest = (
  draft: SetupSettingsDraft,
  selection: readonly UsageSetupOptionId[],
  { setup, android }: Pick<SetupSettingsFacts, 'setup' | 'android'>
): FinishSetupInput => ({
  revision: setup.revision,
  selection: [...selection],
  ...(selection.includes('android') && {
    android: {
      renderDevice: draft.renderDevice,
      inactivityTimeoutSeconds: draft.inactivityTimeoutSeconds,
      downloadImage: draft.downloadImage,
      connectPhones: android.phonesSupported && draft.connectPhones
    }
  }),
  ...(selection.includes('container-workspaces') && { containers: { images: draft.images } }),
  checks: { releases: draft.checkReleases, ...(selection.includes('docker') && { images: draft.checkImages }) }
})

const offeredTimeouts = [900, 3_600, 28_800, keepRunningSeconds]

/** The times to choose from, with the saved one among them when a deployment set another. */
export const idleTimeouts = (saved: number) =>
  offeredTimeouts.includes(saved)
    ? offeredTimeouts
    : [...offeredTimeouts, saved].toSorted((a, b) => (a < 0 || b < 0 ? b - a : a - b))

/** The Android version in the name of an official image, or null for any other image. */
export const androidVersionOf = (image: string) => {
  const version = /:(\d+)\./.exec(image)?.[1]
  return version && redroidImageOf(version) === image ? version : null
}

const winterAndSummer = ['2026-01-15T12:00:00Z', '2026-07-15T12:00:00Z'].map(date => new Date(date))

/** Whether two zones show the same time, in summer and in winter. Zones have many names. */
export const isSameClock = (a: string, b: string) => {
  const shown = (timeZone: string) =>
    winterAndSummer
      .map(date => date.toLocaleString('en-GB', { timeZone, dateStyle: 'short', timeStyle: 'short' }))
      .join()
  try {
    return a === b || shown(a) === shown(b)
  } catch {
    // The browser does not know the zone of the server, so there is nothing to compare.
    return true
  }
}
