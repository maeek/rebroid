import { orchestratorSecretHeader } from '@rebroid/core/access/headers'
import 'server-only'
import { ZodError } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { logger } from '@/server/observability/logger'
import { getRequestId } from '@/server/observability/request-id'
import { getOrchestratorApiUrl } from '@/server/orchestrator/config'
import { parseResponse, type ResponseParser } from '@/server/orchestrator/response-schema'
import { egressUserKinds, type EgressRoutedDevice } from '@/shared/contracts/egress-gateways'

const orchestratorSharedSecret = process.env.ORCHESTRATOR_SHARED_SECRET?.trim()

const getErrorMessage = (error: unknown, fallback: string) => {
  if (!error || typeof error !== 'object' || !('message' in error)) {
    return fallback
  }

  const message = error.message
  if (Array.isArray(message)) {
    return message.join(', ')
  }

  return typeof message === 'string' ? message : fallback
}

export class OrchestratorRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly requestId = 'unknown',
    readonly details?: {
      code?: string
      fields?: string[]
      allowedMethods?: string[]
      retryable?: boolean
      /** Devices that keep the request from completing, such as those still routed through an egress gateway. */
      devices?: EgressRoutedDevice[]
      /** The free space of the server's disk and the least that new work needs, in GB. */
      disk?: { freeGb: number; minimumGb: number }
      /** The orchestrator never answered: the connection failed or timed out. */
      transport?: boolean
      /** An egress gateway attach or rebuild that only a restart of its VPN container can finish. */
      restartNeeded?: boolean
      /** The refused parts of a virtual machine definition change. */
      definitionErrors?: { deviceId: string | null; field: string | null; code: string }[]
    }
  ) {
    super(message)
    this.name = 'OrchestratorRequestError'
  }
}

/** The orchestrator refused because the feature is turned off or this installation cannot run it. */
export const isFeatureOffError = (error: unknown) =>
  error instanceof OrchestratorRequestError &&
  (error.details?.code === 'feature_disabled' || error.details?.code === 'feature_unsupported')

const isNamedDevice = (value: unknown): value is { id: string; name: string; kind?: unknown } =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Record<string, unknown>).id === 'string' &&
  typeof (value as Record<string, unknown>).name === 'string'

const blockingDevices = (details: unknown) => {
  if (!details || typeof details !== 'object') return undefined
  const devices = (details as Record<string, unknown>).devices
  if (!Array.isArray(devices)) return undefined
  return devices.filter(isNamedDevice).map(({ id, name, kind }): EgressRoutedDevice => {
    const known = egressUserKinds.find(candidate => candidate === kind)
    return known ? { id, name, kind: known } : { id, name }
  })
}

const definitionErrors = (body: Record<string, unknown>) => {
  if (!Array.isArray(body.errors)) return undefined
  return body.errors.flatMap((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return []
    const { deviceId, field, code } = entry as Record<string, unknown>
    if (typeof code !== 'string') return []
    return [
      {
        deviceId: typeof deviceId === 'string' ? deviceId : null,
        field: typeof field === 'string' ? field : null,
        code
      }
    ]
  })
}

const diskSpace = ({ code, freeGb, minimumGb }: Record<string, unknown>) =>
  code === 'host_disk_low' && typeof freeGb === 'number' && typeof minimumGb === 'number'
    ? { freeGb, minimumGb }
    : undefined

const parseResponseError = (response: Response, text: string, requestId: string) => {
  let body: unknown
  try {
    body = JSON.parse(text) as unknown
  } catch {
    body = null
  }
  const details = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const devices = blockingDevices(details.details)
  const disk = diskSpace(details)
  return new OrchestratorRequestError(getErrorMessage(body, response.statusText), response.status, requestId, {
    code: typeof details.code === 'string' ? details.code : undefined,
    fields: Array.isArray(details.fields) ? details.fields.filter(field => typeof field === 'string') : undefined,
    ...(typeof details.retryable === 'boolean' && { retryable: details.retryable }),
    ...(devices && { devices }),
    ...(disk && { disk }),
    ...(details.code === 'definition_invalid' && { definitionErrors: definitionErrors(details) }),
    ...((details.restartAvailable === true || details.restartRequired === true) && { restartNeeded: true }),
    ...(Array.isArray(details.allowedMethods) && {
      allowedMethods: details.allowedMethods.filter(method => typeof method === 'string')
    })
  })
}

interface OrchestratorRequestInit extends RequestInit {
  timeoutMs?: number
  duplex?: 'half'
  /** Treat 304 Not Modified as a successful response. */
  allowNotModified?: boolean
}

// Issue paths name contract fields and array positions, never response values.
const invalidResponseIssues = (error: unknown) =>
  error instanceof ZodError
    ? error.issues.slice(0, 10).map(issue => `${issue.path.map(String).join('.') || '(root)'}: ${issue.code}`)
    : undefined

const defaultTimeoutMs = (method = 'GET') => {
  const normalized = method.toUpperCase()
  if (normalized === 'GET' || normalized === 'HEAD') return 10_000
  return 30_000
}

const deadlineSignal = (signal: AbortSignal | null | undefined, timeoutMs: number) => {
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  return signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
}

const defaultHeadersFor = (init: RequestInit | undefined, requestId: string) => {
  const shouldSendJsonContentType = typeof init?.body === 'string'

  return {
    accept: 'application/json',
    ...(shouldSendJsonContentType ? { 'content-type': 'application/json' } : {}),
    ...Object.fromEntries(new Headers(init?.headers)),
    'x-request-id': requestId,
    ...(orchestratorSharedSecret ? { [orchestratorSecretHeader]: orchestratorSharedSecret } : {})
  }
}

const errorHasTimedOut = (error: unknown) => error instanceof Error && error.name === 'TimeoutError'

const transportError = (error: unknown, path: string, method: string, requestId: string, signal: AbortSignal) => {
  logger.error('orchestrator.request_failed', {
    requestId,
    path: path.split('?')[0],
    method,
    errorName: error instanceof Error ? error.name : 'UnknownError'
  })
  return new OrchestratorRequestError(
    `Orchestrator request failed: ${error instanceof Error ? error.message : 'unknown error'}`,
    errorHasTimedOut(error) || errorHasTimedOut(signal.reason) ? 504 : 502,
    requestId,
    { transport: true }
  )
}

const fetchResponse = async (path: string, init?: OrchestratorRequestInit) => {
  const requestId = await getRequestId(new Headers(init?.headers).get('x-request-id'))
  const { timeoutMs = defaultTimeoutMs(init?.method), allowNotModified = false, ...requestInit } = init ?? {}
  const method = requestInit.method ?? 'GET'
  const signal = deadlineSignal(requestInit.signal, timeoutMs)
  let response: Response
  try {
    response = await fetch(getOrchestratorApiUrl(path), {
      ...requestInit,
      cache: 'no-store',
      headers: defaultHeadersFor(requestInit, requestId),
      signal
    })
  } catch (error) {
    if (error instanceof PublicActionError) throw error
    if (error instanceof Error && error.cause instanceof PublicActionError) throw error.cause
    throw transportError(error, path, method, requestId, signal)
  }

  if (!response.ok && !(allowNotModified && response.status === 304)) {
    const body = await readResponseBody(response, path, method, requestId, signal)
    throw parseResponseError(response, body, requestId)
  }
  return { response, requestId, method, signal }
}

const readResponseBody = async (
  response: Response,
  path: string,
  method: string,
  requestId: string,
  signal: AbortSignal
) => {
  try {
    return await response.text()
  } catch (error) {
    throw transportError(error, path, method, requestId, signal)
  }
}

/** Sends a request and validates the JSON response with `parser`. */
export async function request<T>(
  path: string,
  init: OrchestratorRequestInit | undefined,
  parser: ResponseParser<T>
): Promise<T> {
  const { response, requestId, method, signal } = await fetchResponse(path, init)
  const body = await readResponseBody(response, path, method, requestId, signal)
  try {
    return parseResponse(JSON.parse(body) as unknown, parser)
  } catch (error) {
    logger.error('orchestrator.invalid_response', {
      requestId,
      path: path.split('?')[0],
      method,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      issues: invalidResponseIssues(error)
    })
    throw new OrchestratorRequestError('The orchestrator returned an invalid response.', 502, requestId)
  }
}

/** Sends a request whose response body the caller does not use. */
export async function requestVoid(path: string, init?: OrchestratorRequestInit): Promise<void> {
  const { response, requestId, method, signal } = await fetchResponse(path, init)
  await readResponseBody(response, path, method, requestId, signal)
}

export async function responseRequest(path: string, init?: OrchestratorRequestInit): Promise<Response> {
  return (await fetchResponse(path, init)).response
}

export const emptyRequest = <T>(
  path: string,
  parser: ResponseParser<T>,
  init?: Omit<OrchestratorRequestInit, 'body'>
) => request(path, init, parser)

type JsonMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE'
type JsonRequestInit = Omit<OrchestratorRequestInit, 'method' | 'body'>

const jsonInit = (method: JsonMethod, body: unknown, init?: JsonRequestInit): OrchestratorRequestInit => ({
  ...init,
  method,
  body: JSON.stringify(body)
})

export const jsonRequest = <T>(
  path: string,
  method: JsonMethod,
  body: unknown,
  parser: ResponseParser<T>,
  init?: JsonRequestInit
) => request(path, jsonInit(method, body, init), parser)

/** Sends a JSON body and ignores the response body. */
export const jsonRequestVoid = (path: string, method: JsonMethod, body: unknown, init?: JsonRequestInit) =>
  requestVoid(path, jsonInit(method, body, init))

// The deadline covers the whole streamed body, so it matches the web server's own five-minute
// request limit instead of the 30 s used for other mutations. A browser disconnect still ends it early.
const streamedUploadTimeoutMs = 5 * 60_000

export const streamRequest = <T>(
  path: string,
  method: 'POST' | 'PUT' | 'PATCH',
  body: ReadableStream<Uint8Array>,
  contentType: string,
  parser: ResponseParser<T>,
  init?: Omit<OrchestratorRequestInit, 'method' | 'body' | 'headers' | 'duplex'> & { headers?: Record<string, string> }
) =>
  request(
    path,
    {
      timeoutMs: streamedUploadTimeoutMs,
      ...init,
      method,
      body,
      headers: { ...init?.headers, 'content-type': contentType },
      duplex: 'half'
    },
    parser
  )
