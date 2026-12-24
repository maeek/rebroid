import { runRouteHandler } from '@/server/http/route-handler'
import { readDockerHostList } from '@/server/orchestrator/platform/docker-hosts'

export const GET = (request: Request) =>
  runRouteHandler(() => readDockerHostList({ response: 'api', signal: request.signal }))
