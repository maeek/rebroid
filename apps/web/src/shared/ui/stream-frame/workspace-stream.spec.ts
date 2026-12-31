import { describe, expect, it, vi } from 'vitest'
import { ActionResultError } from '@/shared/actions/action-result'
import { streamRefusalOf } from './workspace-stream'

vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn() }))

const failure = (status: number, messageKey?: string) =>
  new ActionResultError({
    message: 'Failed',
    messageKey: messageKey as never,
    code: 'conflict',
    status,
    requestId: 'req-1'
  })

describe('a stream of a workspace', () => {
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
})
