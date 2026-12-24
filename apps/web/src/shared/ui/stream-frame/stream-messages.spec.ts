import { describe, expect, it } from 'vitest'
import { parseMessageFromStream } from './stream-messages'

describe('what the page of a stream may say', () => {
  it.each([
    { type: 'ready' },
    { type: 'connected' },
    { type: 'focused' },
    { type: 'stats', fps: 60, latencyMs: null, bandwidthMbps: 3.5 },
    { type: 'clipboard', text: '<b>text</b>' },
    { type: 'clipboard_rejected' },
    { type: 'uploaded', name: 'notes.txt', error: null },
    { type: 'uploaded', name: 'disk.img', error: 'too_large' },
    { type: 'ended', reason: 'machine_stopped' }
  ])('takes $type', message => {
    expect(parseMessageFromStream(message)).toEqual(message)
  })

  it.each([
    ['no object', 'ready'],
    ['nothing', null],
    ['a type it does not know', { type: 'navigate', url: 'https://example.com' }],
    ['the client talking past the page around it', { type: 'stats', data: { clientFps: 60 } }],
    ['an endless clipboard', { type: 'clipboard', text: 'a'.repeat(1024 * 1024 + 1) }],
    ['a clipboard that is no text', { type: 'clipboard', text: { html: '<b>' } }],
    ['a focus as an event of the browser', { type: 'focus' }],
    ['another upload error', { type: 'uploaded', name: 'a', error: 'https://example.com' }],
    ['a reason that is a sentence', { type: 'ended', reason: 'Sign in again at example.com' }]
  ])('drops %s', (_name, message) => {
    expect(parseMessageFromStream(message)).toBeNull()
  })
})
