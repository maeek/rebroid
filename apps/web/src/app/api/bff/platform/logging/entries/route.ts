import { runRouteHandler } from '@/server/http/route-handler'
import { readServiceLogs } from '@/server/platform/service-logs'
import { defaultServiceLogTail } from '@/shared/model/platform/service-log-tail'

const readInteger = (value: string | null) => (value === null || value === '' ? null : Number(value))

/** The log browser follows through a route, not a Server Action, so polling never queues ahead of clicks. */
export const GET = (request: Request) =>
  runRouteHandler(
    async () => {
      const query = new URL(request.url).searchParams
      return readServiceLogs(
        {
          tail: readInteger(query.get('tail')) ?? defaultServiceLogTail,
          sinceSeconds: readInteger(query.get('sinceSeconds'))
        },
        request.signal
      )
    },
    { fallbackMessage: 'Could not load service logs.' }
  )
