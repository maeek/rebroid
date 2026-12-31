import type { UsageSetup, UsageSetupOptionId } from './feature-flags'
import type { StarterImageId } from '@/shared/model/setup/starter-images'
import type { HostGraphics } from '@rebroid/core/contracts/android-devices'

/** What the settings step shows, read when it opens. */
export type SetupSettingsFacts = {
  setup: UsageSetup
  android: {
    graphics: HostGraphics['devices']
    /** The GPU that devices render with now, or null for software. */
    renderDevice: string | null
    inactivityTimeoutSeconds: number
    image: string
    /** Whether this deployment can reach phones over USB or the network. */
    phonesSupported: boolean
  }
  /** Whether each check runs by itself now. */
  checks: { releases: boolean; images: boolean }
  timeZone: string
}

/** Everything the first setup saves, sent once by its last step. A part that was not chosen is left out. */
export type FinishSetupInput = {
  revision: number
  selection: UsageSetupOptionId[]
  android?: {
    renderDevice: string | null
    inactivityTimeoutSeconds: number
    downloadImage: boolean
    connectPhones: boolean
  }
  containers?: { images: StarterImageId[] }
  checks: { releases: boolean; images?: boolean }
}

/** What follows the setup and can fail without undoing it. */
export type SetupFollowUp = 'phones' | 'download' | 'containers'

export type FinishedSetup = { failed: SetupFollowUp[] }
