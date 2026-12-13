import { isActionResult, unwrapActionResult } from '@/shared/actions/action-result'

async function requestBff<T>(url: string, options: RequestInit): Promise<T> {
  const response = await fetch(url, options)
  const payload: unknown = await response.json().catch(() => null)
  options.signal?.throwIfAborted()
  if (!isActionResult<T>(payload)) throw new Error('The server returned an invalid response.')
  return unwrapActionResult(payload)
}

/** Polls retry on their next tick, so a stalled read is dropped instead of holding the query open. */
const bffReadTimeoutMs = 15_000

const readSignal = (signal?: AbortSignal) => {
  const timeout = AbortSignal.timeout(bffReadTimeoutMs)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

export const getBff = <T>(url: string, signal?: AbortSignal) =>
  requestBff<T>(url, { cache: 'no-store', signal: readSignal(signal) })

/** Lets the browser revalidate a cached response, for routes that send an ETag. */
export const getRevalidatedBff = <T>(url: string, signal?: AbortSignal) =>
  requestBff<T>(url, { cache: 'no-cache', signal: readSignal(signal) })

export const sendBff = <T>(
  url: string,
  body: unknown,
  method: 'POST' | 'PATCH' | 'DELETE' = 'POST',
  signal?: AbortSignal
) =>
  requestBff<T>(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal
  })
