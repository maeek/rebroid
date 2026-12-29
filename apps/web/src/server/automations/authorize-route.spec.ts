import { workspaceCallerHeaders } from '@rebroid/core/access/headers'
import { AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER } from '@rebroid/core/automation/ai-run'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/internal/automations/authorize/route'
import { reauthorizeApiToken } from '@/server/auth/api-tokens'
import { PublicActionError } from '@/server/errors/public-action-error'
import { authorizeAutomationExecution } from './authorize-execution'
vi.mock('./authorize-execution', () => ({ authorizeAutomationExecution: vi.fn() }))
vi.mock('@/server/auth/api-tokens', () => ({ reauthorizeApiToken: vi.fn() }))
describe('private execution authorization endpoint', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.mocked(authorizeAutomationExecution).mockReset()
    vi.mocked(reauthorizeApiToken).mockReset()
  })
  it('rejects unauthenticated requests before parsing or authorizing', async () => {
    vi.stubEnv('ORCHESTRATOR_SHARED_SECRET', 'secret')
    const response = await POST(
      new Request('http://web/api/internal/automations/authorize', { method: 'POST', body: 'invalid' })
    )
    expect(response.status).toBe(401)
    expect(authorizeAutomationExecution).not.toHaveBeenCalled()
  })
  it.each([
    [new PublicActionError('denied', { code: 'forbidden' }), 403],
    [new Error('upstream unavailable'), 503]
  ])('fails closed when authorization returns %s', async (error, status) => {
    vi.stubEnv('ORCHESTRATOR_SHARED_SECRET', 'secret')
    vi.mocked(authorizeAutomationExecution).mockRejectedValue(error)
    const response = await POST(
      new Request('http://web/api/internal/automations/authorize', {
        method: 'POST',
        headers: { 'x-orchestrator-secret': 'secret' },
        body: JSON.stringify({
          ownerUserId: 'u',
          targetDeviceId: 'a',
          definition: { spec: { inputs: [{ key: 'machine', type: 'android', required: true }], steps: [] } },
          operation: 'start'
        })
      })
    )
    expect(response.status).toBe(status)
    expect(authorizeAutomationExecution).toHaveBeenCalledWith(expect.objectContaining({ operation: 'start' }))
  })
  describe('on a virtual machine', () => {
    const machine = { kind: 'virtual-machine', hostId: 'local', uuid: 'a0000000-0000-4000-8000-000000000001' }
    const send = (fields: object) => {
      vi.stubEnv('ORCHESTRATOR_SHARED_SECRET', 'secret')
      vi.mocked(authorizeAutomationExecution).mockResolvedValue({ maxOpenApps: null, canUseInternet: false })
      return POST(
        new Request('http://web/api/internal/automations/authorize', {
          method: 'POST',
          headers: { 'x-orchestrator-secret': 'secret' },
          body: JSON.stringify({
            ownerUserId: 'u',
            definition: { spec: { inputs: [{ key: 'machine', type: 'android', required: true }], steps: [] } },
            operation: 'attach',
            ...fields
          })
        })
      )
    }

    it('passes the machine on', async () => {
      const response = await send({ target: machine, command: 'machine.start' })
      expect(response.status).toBe(204)
      expect(authorizeAutomationExecution).toHaveBeenCalledWith(
        expect.objectContaining({ target: machine, command: 'machine.start' })
      )
    })
    it('reads the token again before every command, and passes its scopes on', async () => {
      const apiTokenId = '3f0a4c1e-6a51-4d56-9a5e-1c2d3e4f5a6b'
      const scopes = ['runs:start', 'virtual-machines:use'] as const
      vi.mocked(reauthorizeApiToken).mockReturnValue({ tokenId: apiTokenId, scopes } as never)
      const start = () => send({ target: machine, command: 'machine.start', apiTokenId })
      expect((await start()).status).toBe(204)
      expect(vi.mocked(reauthorizeApiToken).mock.calls).toEqual([['u', apiTokenId, 'runs:start', 'machines:control']])
      expect(authorizeAutomationExecution).toHaveBeenCalledWith(
        expect.objectContaining({ target: machine, token: { tokenId: apiTokenId, scopes } })
      )
      vi.mocked(authorizeAutomationExecution).mockClear()
      vi.mocked(reauthorizeApiToken).mockImplementation(() => {
        throw new PublicActionError('denied', { code: 'forbidden' })
      })
      expect((await start()).status).toBe(403)
      expect(authorizeAutomationExecution).not.toHaveBeenCalled()
    })
    it('asks a token for a device for no other scope', async () => {
      const apiTokenId = '3f0a4c1e-6a51-4d56-9a5e-1c2d3e4f5a6b'
      expect((await send({ targetDeviceId: 'a', apiTokenId })).status).toBe(204)
      expect(vi.mocked(reauthorizeApiToken).mock.calls).toEqual([['u', apiTokenId, 'runs:start', 'machines:control']])
    })
    it.each([
      ['no target', {}],
      ['a device beside it', { target: machine, targetDeviceId: 'a' }],
      ['a device in its place', { target: { kind: 'device', id: 'a' } }]
    ])('rejects %s', async (_, fields) => {
      expect((await send(fields)).status).toBe(400)
      expect(authorizeAutomationExecution).not.toHaveBeenCalled()
    })
  })
  it('answers the start of a container workspace with the groups', async () => {
    vi.stubEnv('ORCHESTRATOR_SHARED_SECRET', 'secret')
    const apiTokenId = '3f0a4c1e-6a51-4d56-9a5e-1c2d3e4f5a6b'
    const target = { kind: 'container-workspace', id: '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01' }
    const start = (groupIds?: string[]) => {
      vi.mocked(authorizeAutomationExecution).mockResolvedValue({ maxOpenApps: 2, canUseInternet: false, groupIds })
      return POST(
        new Request('http://web/api/internal/automations/authorize', {
          method: 'POST',
          headers: { 'x-orchestrator-secret': 'secret' },
          body: JSON.stringify({
            ownerUserId: 'u',
            target,
            apiTokenId,
            definition: {
              spec: { inputs: [{ key: 'machine', type: 'container-workspace', required: true }], steps: [] }
            },
            operation: 'start'
          })
        })
      )
    }
    const response = await start(['g1', 'g2'])
    expect(response.status).toBe(204)
    expect(response.headers.get(workspaceCallerHeaders.groups)).toBe('g1,g2')
    expect(vi.mocked(reauthorizeApiToken).mock.calls).toEqual([['u', apiTokenId, 'runs:start', 'machines:control']])
    expect((await start([])).headers.get(workspaceCallerHeaders.groups)).toBe('')
    expect((await start()).headers.has(workspaceCallerHeaders.groups)).toBe(false)
  })
  it('rejects legacy requests that specify a policy without an operation', async () => {
    vi.stubEnv('ORCHESTRATOR_SHARED_SECRET', 'secret')
    const response = await POST(
      new Request('http://web/api/internal/automations/authorize', {
        method: 'POST',
        headers: { 'x-orchestrator-secret': 'secret' },
        body: JSON.stringify({
          ownerUserId: 'u',
          targetDeviceId: 'a',
          definition: { spec: { inputs: [{ key: 'machine', type: 'android', required: true }], steps: [] } },
          startPolicy: 'start-if-needed'
        })
      })
    )
    expect(response.status).toBe(400)
    expect(authorizeAutomationExecution).not.toHaveBeenCalled()
  })
  it.each([{ capabilities: [] }, { capabilities: ['flow.wait'] }])(
    'requires support for authorized AI defaults (%j)',
    async ({ capabilities }) => {
      vi.stubEnv('ORCHESTRATOR_SHARED_SECRET', 'secret')
      vi.mocked(authorizeAutomationExecution).mockResolvedValue({
        maxOpenApps: null,
        canUseInternet: false,
        defaultAiCapabilities: capabilities
      })
      const request = (headers: Record<string, string>) =>
        new Request('http://web/api/internal/automations/authorize', {
          method: 'POST',
          headers: { 'x-orchestrator-secret': 'secret', ...headers },
          body: JSON.stringify({
            ownerUserId: 'u',
            targetDeviceId: 'a',
            definition: { spec: { inputs: [{ key: 'machine', type: 'android', required: true }], steps: [] } },
            operation: 'attach'
          })
        })

      expect((await POST(request({}))).status).toBe(503)
      const response = await POST(request({ [AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER]: '1' }))
      expect(response.status).toBe(204)
      expect(response.headers.get(AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER)).toBe(capabilities.join(','))
    }
  )
})
