import { runRouteHandler } from '@/server/http/route-handler'
import { readPlatformContainerLogs } from '@/server/orchestrator/platform/container-live-reads'
import { localDockerHostId } from '@/shared/model/platform/docker-host'

type RouteContext = { params: Promise<{ id: string }> }

const readInteger = (value: string | null) => (value === null || value === '' ? null : Number(value))

export const GET = (request: Request, context: RouteContext) =>
  runRouteHandler(
    async () => {
      const query = new URL(request.url).searchParams
      return readPlatformContainerLogs(
        {
          hostId: query.get('host') ?? localDockerHostId,
          id: (await context.params).id,
          tail: readInteger(query.get('tail')) ?? 500,
          sinceSeconds: readInteger(query.get('sinceSeconds'))
        },
        { response: 'api', signal: request.signal }
      )
    },
    { fallbackMessage: 'Could not load container logs.' }
  )
