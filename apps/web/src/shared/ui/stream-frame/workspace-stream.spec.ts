import { afterEach, describe, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import {
  closeReasonOf,
  openWorkspaceStream,
  streamEndingOf,
  streamRefusalOf,
  streamGivesFiles,
  streamTakesFiles,
  takeTicket
} from './workspace-stream'
import type { ConsoleClosure } from '@/shared/ui/console-player/console-session'

vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn() }))

const ticket = 'T'.repeat(43)
const failure = (status: number, messageKey?: string) =>
  new ActionResultError({
    message: 'Failed',
    messageKey: messageKey as never,
    code: 'conflict',
    status,
    requestId: 'req-1'
  })

afterEach(() => vi.clearAllMocks())

describe('a stream of a workspace', () => {
  it('gives its ticket once and shows it nowhere', async () => {
    vi.mocked(sendBff).mockResolvedValue({
      framePath: '/w/one/',
      ticket,
      rights: { control: false },
      offers: { clipboard: true, uploads: true, downloads: true },
      expiresAt: '2026-01-01T00:00:00.000Z'
    })
    const { signal } = new AbortController()
    const session = await openWorkspaceStream('a/b', signal)
    expect(sendBff).toHaveBeenCalledWith('/api/bff/container-workspaces/a%2Fb/streams', {}, 'POST', signal)
    expect(JSON.stringify(session)).not.toContain(ticket)
    expect(session.capabilities).toEqual({ control: false, clipboard: false })
    expect([streamTakesFiles(session), streamGivesFiles(session)]).toEqual([false, false])
    expect(takeTicket(session)).toBe(ticket)
    expect(takeTicket(session)).toBeNull()
  })

  it.each([
    { clipboard: true, uploads: false, downloads: true },
    { clipboard: false, uploads: true, downloads: false }
  ])('gives control only what the workspace offers (%o)', async offers => {
    vi.mocked(sendBff).mockResolvedValue({
      framePath: '/w/one/',
      ticket,
      rights: { control: true },
      offers,
      expiresAt: '2026-01-01T00:00:00.000Z'
    })
    const session = await openWorkspaceStream('one', new AbortController().signal)
    expect(session.capabilities).toEqual({ control: true, clipboard: offers.clipboard })
    expect([streamTakesFiles(session), streamGivesFiles(session)]).toEqual([offers.uploads, offers.downloads])
  })

  it.each([
    [failure(429, 'errors.orchestrator.workspace_session_limit'), 'session-limit'],
    [failure(409, 'errors.orchestrator.workspace_relay_unavailable'), 'relay-unavailable'],
    [failure(409, 'errors.orchestrator.workspace_not_running'), 'not-running'],
    [failure(409, 'errors.containerWorkspaces.streamNeedsHttps'), 'needs-https'],
    [failure(403, 'errors.auth.accessChanged'), 'no-access'],
    [failure(404), 'feature-off'],
    [failure(404, 'errors.orchestrator.not_found'), null],
    [failure(409, 'errors.orchestrator.conflict'), null],
    [new TypeError('Failed to fetch'), null]
  ])('knows why it was refused (%#)', (error, refusal) => {
    expect(streamRefusalOf(error)).toBe(refusal)
  })

  it.each<[ConsoleClosure, string]>([
    ['machine_stopped', 'machine_stopped'],
    ['protocol_error', 'client_failed'],
    ['lost', 'lost'],
    ['workflow', 'lost']
  ])('has words for the closure %s', (closure, ending) => {
    expect(streamEndingOf(closure)).toBe(ending)
  })

  it('does not try again without the client', () => {
    expect(closeReasonOf('client_failed')).toBe('protocol_error')
    expect(closeReasonOf('connection_lost')).toBe('connection_lost')
  })
})
