import { z } from 'zod'
import type { StreamSettings } from './stream-quality'

/** More than the page of the stream passes on, which holds the text to 1 MiB. */
const maxClipboardLength = 1024 * 1024
const measured = z.number().nonnegative().nullable()

/**
 * What the page of a stream tells the console. It shows a container, so nothing it says is trusted beyond this. The
 * whole exchange is described at the top of `deploy/stream-client/shell.js`.
 */
const messageFromStreamSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('connected') }),
  z.object({ type: z.literal('focused') }),
  z.object({ type: z.literal('stats'), fps: measured, latencyMs: measured, bandwidthMbps: measured }),
  z.object({ type: z.literal('clipboard'), text: z.string().max(maxClipboardLength) }),
  z.object({ type: z.literal('clipboard_rejected') }),
  z.object({
    type: z.literal('uploaded'),
    name: z.string().max(1024),
    error: z.enum(['too_large', 'failed']).nullable()
  }),
  z.object({ type: z.literal('ended'), reason: z.string().regex(/^[a-z_]{1,40}$/) })
])
export type MessageFromStream = z.output<typeof messageFromStreamSchema>
export type StreamStatistics = Omit<Extract<MessageFromStream, { type: 'stats' }>, 'type'>
export type StreamUploadError = Extract<MessageFromStream, { type: 'uploaded' }>['error']

export const parseMessageFromStream = (data: unknown): MessageFromStream | null =>
  messageFromStreamSchema.safeParse(data).data ?? null

/** What the console tells the page of a stream. */
export type MessageToStream =
  | { type: 'open'; ticket: string; options: StreamSettings & { volume: number; muted: boolean } }
  | ({ type: 'settings' } & StreamSettings)
  | { type: 'volume'; value: number }
  | { type: 'mute'; value: boolean }
  | { type: 'keyboard' }
  /** Null for both follows the frame. */
  | { type: 'resolution'; width: number | null; height: number | null }
  | { type: 'clipboard'; text: string }
  | { type: 'upload'; files: File[] }
