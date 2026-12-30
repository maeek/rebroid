import type { ReleaseCheck } from '@rebroid/core/contracts/release-check'

/** What is known about a newer release of Rebroid, and whether Rebroid looks for one by itself. */
export interface ReleaseStatus extends ReleaseCheck {
  automatic: { taskId: string; enabled: boolean; nextRunAt: string | null }
}
