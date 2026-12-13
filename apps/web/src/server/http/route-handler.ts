import 'server-only'
import { toActionError } from '@/server/actions/safe-action'
import { logger } from '@/server/observability/logger'
import { getRequestId } from '@/server/observability/request-id'
import { actionError, actionOk } from '@/shared/actions/action-result'

type RouteFailureOptions = {
  fallbackMessage?: string
  /** Extra headers for the failure response, such as Server-Timing. */
  failureHeaders?: () => HeadersInit
}

const failureResponse = (
  error: unknown,
  requestId: string,
  { fallbackMessage, failureHeaders }: RouteFailureOptions = {}
) => {
  const publicError = toActionError(error, requestId, fallbackMessage)
  logger.error('route_handler.failed', {
    requestId,
    errorName: error instanceof Error ? error.name : 'UnknownError',
    errorCode: publicError.code,
    errorStatus: publicError.status
  })
  const headers = new Headers(failureHeaders?.())
  headers.set('x-request-id', requestId)
  return Response.json(actionError(publicError, requestId), {
    status: publicError.status ?? 500,
    headers
  })
}

export const runRouteHandler = async <T>(operation: () => Promise<T> | T, options?: RouteFailureOptions) => {
  const requestId = await getRequestId()
  try {
    return Response.json(actionOk(await operation(), requestId), {
      headers: { 'x-request-id': requestId }
    })
  } catch (error) {
    return failureResponse(error, requestId, options)
  }
}

/**
 * For routes whose success body is not an ActionResult: files, images, event streams, and raw JSON read by
 * upload and polling clients. Failures still go through the error catalog as an ActionResult.
 */
export const runResponseRouteHandler = async (
  operation: (requestId: string) => Promise<Response> | Response,
  options: RouteFailureOptions = {}
): Promise<Response> => {
  const requestId = await getRequestId()
  try {
    const response = await operation(requestId)
    if (!response.headers.has('x-request-id')) response.headers.set('x-request-id', requestId)
    return response
  } catch (error) {
    return failureResponse(error, requestId, options)
  }
}
