import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { enforceStreamingLimit } from '@/server/upload-proxy/streaming-upload'

export const routeResourceId = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .refine(id => id !== '.' && id !== '..')

/** Grid page parameters as they appear in a page URL: up to 20 short string values, read by the grid's own parser. */
export const routeGridQuery = z
  .record(z.string().max(64), z.string().max(500))
  .refine(params => Object.keys(params).length <= 20)

export function parseRouteInput<T>(schema: z.ZodType<T>, value: unknown, message = 'Invalid request parameters.'): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new PublicActionError(message, { code: 'validation', status: 400 })
  return parsed.data
}

/** Parses a request's query string, as an object of its last value per name, with `parseRouteInput`. */
export function parseRouteQuery<T>(source: Request | URL, schema: z.ZodType<T>, message?: string): T {
  const url = source instanceof URL ? source : new URL(source.url)
  return parseRouteInput(schema, Object.fromEntries(url.searchParams), message)
}

export async function readRouteJson(
  request: Request,
  message = 'Invalid JSON request body.',
  maxBytes = 256 * 1024,
  tooLargeMessage = 'The JSON request body is too large.'
): Promise<unknown> {
  try {
    const body = request.body && enforceStreamingLimit(request.body, maxBytes, tooLargeMessage)
    return await new Response(body).json()
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    throw new PublicActionError(message, { code: 'validation', status: 400 })
  }
}

// Route handlers always expose a body stream, even for requests without one, so read it to find out.
export async function readOptionalRouteJson(
  request: Request,
  options: { maxBytes?: number; requireJsonContentType?: boolean } = {}
): Promise<unknown> {
  const { maxBytes = 256 * 1024, requireJsonContentType = true } = options
  const body = request.body && enforceStreamingLimit(request.body, maxBytes, 'The JSON request body is too large.')
  const text = await new Response(body).text()
  if (!text.trim()) return undefined
  if (
    requireJsonContentType &&
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
  ) {
    throw new PublicActionError('Send JSON with Content-Type application/json.', { code: 'validation', status: 415 })
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new PublicActionError('Invalid JSON request body.', { code: 'validation', status: 400 })
  }
}

export async function parseBoundedRouteJson<T>(
  request: Request,
  schema: z.ZodType<T>,
  options: { maxBytes: number; tooLargeMessage: string; invalidMessage: string }
) {
  const input = await readRouteJson(request, options.invalidMessage, options.maxBytes, options.tooLargeMessage)
  return parseRouteInput(schema, input, options.invalidMessage)
}
