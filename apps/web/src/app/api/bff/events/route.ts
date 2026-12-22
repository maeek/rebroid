import { runRouteHandler } from '@/server/http/route-handler'
import { createLiveEventStream } from '@/server/orchestrator/live-events/live-event-stream'

export const POST = (request: Request) => runRouteHandler(() => createLiveEventStream(request.signal))
