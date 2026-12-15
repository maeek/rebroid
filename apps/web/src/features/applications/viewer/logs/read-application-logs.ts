import { getBff } from '@/lib/http/bff'
import type { ApplicationLog } from '@/shared/contracts/application'

/**
 * Reads an app's logs through a route, not a Server Action: actions run one at a time per page and a Live poll
 * would queue ahead of the user's clicks.
 */
export const readApplicationLogs = (
  id: string,
  source: ApplicationLog['source'],
  tail: number,
  signal?: AbortSignal
) => {
  const query = new URLSearchParams({ source, tail: String(tail) })
  return getBff<ApplicationLog>(`/api/bff/devices/${encodeURIComponent(id)}/runtime/logs?${query.toString()}`, signal)
}
