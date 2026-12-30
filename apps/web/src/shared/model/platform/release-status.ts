import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import type { ReleaseStatus } from '@/shared/contracts/release-status'

export const releaseStatusPath = '/api/bff/platform/release-status'
/** Rebroid itself looks about once a day, so there is seldom anything new. */
const intervalMs = 15 * 60_000

/** One answer for the sidebar and the Updates page, so that a change on the page shows in the sidebar at once. */
export const useReleaseStatus = ({ enabled, initialData }: { enabled: boolean; initialData?: ReleaseStatus }) =>
  usePollingQuery<ReleaseStatus>(
    'platform:release-status',
    ({ signal }) => getBff<ReleaseStatus>(releaseStatusPath, signal),
    { enabled, intervalMs, initialData }
  )
