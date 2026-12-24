import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { streamOrigin } from './stream-origin'

const configure = ({ host = '', port = '' }: { host?: string; port?: string }) => {
  vi.stubEnv('REBROID_STREAM_HOST', host)
  vi.stubEnv('REBROID_STREAM_PORT', port)
}

beforeEach(() => configure({}))
afterEach(() => vi.unstubAllEnvs())

describe('streamOrigin', () => {
  it.each([
    ['https://rebroid.example:3443', 'https://rebroid.example:3444'],
    ['https://rebroid.example', 'https://rebroid.example:3444'],
    ['https://192.168.1.10:3443', 'https://192.168.1.10:3444'],
    ['https://[::1]:3443', 'https://[::1]:3444']
  ])('is a second port of the console at %s', (console, expected) => {
    expect(streamOrigin(console)).toBe(expected)
  })

  it('uses the published port', () => {
    configure({ port: '4444' })
    expect(streamOrigin('https://rebroid.example:3443')).toBe('https://rebroid.example:4444')
  })

  it('leaves out the default port, as browsers do', () => {
    configure({ port: '443' })
    expect(streamOrigin('https://rebroid.example:3443')).toBe('https://rebroid.example')
  })

  it.each([
    ['stream.example', 'https://rebroid.example:3443', 'https://stream.example:3443'],
    ['stream.example', 'https://rebroid.example', 'https://stream.example'],
    ['stream.example:8443', 'https://rebroid.example', 'https://stream.example:8443'],
    ['stream.example:443', 'https://rebroid.example:3443', 'https://stream.example'],
    [' Stream.Example ', 'https://rebroid.example', 'https://stream.example']
  ])('uses the host name %s for the console at %s', (host, console, expected) => {
    configure({ host, port: '4444' })
    expect(streamOrigin(console)).toBe(expected)
  })

  it.each([
    null,
    '',
    'http://rebroid.example:3001',
    "https://rebroid.example;script-src 'unsafe-inline'",
    'https://a;b'
  ])('is null for the console origin %j', console => {
    expect(streamOrigin(console)).toBeNull()
  })

  it.each([
    { port: 'high' },
    { port: '70000' },
    { port: '127.0.0.1:3444' },
    { host: 'https://stream.example' },
    { host: 'stream.example/path' },
    { host: "stream.example; script-src 'unsafe-inline'" }
  ])('is null for the setting %j', setting => {
    configure(setting)
    expect(streamOrigin('https://rebroid.example:3443')).toBeNull()
  })

  it('is never the origin of the console itself', () => {
    configure({ port: '3443' })
    expect(streamOrigin('https://rebroid.example:3443')).toBeNull()
    configure({ host: 'rebroid.example' })
    expect(streamOrigin('https://rebroid.example:3443')).toBeNull()
  })
})
