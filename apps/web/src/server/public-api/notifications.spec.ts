import { beforeEach, describe, expect, it, vi } from 'vitest'
import { issueApiToken } from '@/server/auth/api-tokens'
import { withOperationActor } from '@/server/auth/operation-actor'
import { userService } from '@/server/auth/user'
import { sendMessage } from '@/server/orchestrator/alerts/messages'
import { usePublicMachineApi } from '@/test/public-machine-api'
import { createTestSessionIdentity } from '@/test/test-administrator'
import type { AlertDestination } from '@/shared/contracts/alerts'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))

const id = 'a0000000-0000-4000-8000-000000000001'
const phone: AlertDestination = {
  id,
  name: 'My phone',
  type: 'ntfy',
  enabled: true,
  openToAll: false,
  server: 'ntfy.example.com',
  lastSentAt: null,
  problem: null,
  createdAt: '2026-12-29T10:00:00.000Z'
}
const path = `/notification-destinations/${id}/messages`
const upstream = `POST /platform/alerts/destinations/${id}/messages`

describe('messages through the public API', () => {
  const api = usePublicMachineApi()
  const { send, tokenFor } = api

  const tokenOfUser = async (permissions: Record<string, boolean>) => {
    const administrator = { identity: api.identity, requestId: 'test' }
    const group = await userService.createGroup({ name: 'Operators', permissions }, administrator)
    const { id: userId } = await userService.createUser(
      { username: 'operator', password: 'temporary-password', groupIds: [group.id] },
      administrator
    )
    const user = await userService.completeRequiredPasswordChange(userId, 'temporary-password', 'replacement-password')
    return issueApiToken(createTestSessionIdentity(user), {
      name: 'token',
      scopes: ['notifications:send'],
      expiryDays: 7
    }).credential
  }

  beforeEach(() => {
    ;(globalThis as { rebroidSentMessages?: Map<string, unknown> }).rebroidSentMessages?.clear()
    api.answers['GET /platform/alerts/destinations'] = {
      destinations: [
        phone,
        { ...phone, id: 'chat', name: 'Chat', openToAll: true },
        { ...phone, id: 'off', openToAll: true, enabled: false }
      ]
    }
    api.answers[upstream] = phone
  })

  it('has a scope of its own, and shows nothing of an address', async () => {
    expect((await send(tokenFor(['platform:write']), 'POST', path, { text: 'Done' })).status).toBe(403)
    const credential = tokenFor(['notifications:send'])
    const sent = await send(credential, 'POST', path, { text: 'Done' })
    expect(sent).toMatchObject({ status: 200, body: { id, name: 'My phone', type: 'ntfy' } })
    expect(JSON.stringify(sent.body)).not.toContain('example.com')
    expect(api.changes).toEqual([{ path: upstream, body: { text: 'Done', administrator: true } }])
  })

  it('leaves other accounts the destinations that are open to all', async () => {
    const credential = await tokenOfUser({ 'api-tokens:manage': true, 'automations:run': true })
    expect((await send(credential, 'GET', '/notification-destinations')).body).toEqual([
      { id: 'chat', name: 'Chat', type: 'ntfy' }
    ])
    await send(credential, 'POST', path, { text: 'Done' })
    expect(api.changes).toMatchObject([{ body: { administrator: false } }])
  })

  it('names the workflow that sends it, unless the message has a title', async () => {
    const actor = {
      ownerUserId: 'admin',
      groupIds: [],
      isPlatformAdmin: true,
      permissions: { 'automations:run': true },
      quotas: {} as never,
      workflow: { runId: 'run', workflowId: 'flow', workflowName: 'Nightly', stepId: 'tell', trigger: 'schedule' }
    } as const
    await withOperationActor(actor, () => sendMessage(id, { text: 'Done' }))
    await withOperationActor(actor, () => sendMessage(id, { text: 'Done', title: 'Backup' }))
    expect(api.changes).toMatchObject([{ body: { title: 'Nightly' } }, { body: { title: 'Backup' } }])
  })

  it('stops a loop that sends without end, and still lets another workflow say that it failed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const sendFrom = (workflowId: string, stepId: string, destination = id) => {
        api.answers[`POST /platform/alerts/destinations/${destination}/messages`] = phone
        const workflow = { runId: 'run', workflowId, workflowName: 'Flow', stepId, trigger: 'schedule' } as const
        const actor = {
          ownerUserId: 'admin',
          groupIds: [],
          isPlatformAdmin: true,
          permissions: { 'automations:run': true },
          quotas: {} as never,
          workflow
        }
        return withOperationActor(actor, () => sendMessage(destination, { text: 'Hi' }))
      }
      for (let sent = 0; sent < 20; sent++) await sendFrom('noisy', 'tell')
      vi.advanceTimersByTime(3 * 60_000)
      await expect(sendFrom('noisy', 'tell')).rejects.toMatchObject({
        code: 'rate_limited',
        message: expect.stringMatching(/^This step sent 20 messages .* in 7 minutes\.$/)
      })
      await sendFrom('noisy', 'tell-me')
      await sendFrom('backup', 'tell-me')
      await sendFrom('noisy', 'tell', 'other')
      for (let sent = 0; sent < 8; sent++) await sendFrom(`flow-${sent}`, 'tell')
      await expect(sendFrom('late', 'tell')).rejects.toThrow('Your account sent 30 messages')
      vi.advanceTimersByTime(8 * 60_000)
      await sendFrom('noisy', 'tell')
    } finally {
      vi.useRealTimers()
    }
  })

  it('refuses an account that runs no workflows', async () => {
    const credential = await tokenOfUser({ 'api-tokens:manage': true })
    expect((await send(credential, 'POST', path, { text: 'Done' })).status).toBe(403)
    expect(api.changes).toEqual([])
  })

  it('tells a message that was refused from one that may have arrived', async () => {
    const credential = tokenFor(['notifications:send'])
    const failing = (problem: AlertDestination['problem']) => {
      api.answers[upstream] = { ...phone, problem }
      return send(credential, 'POST', path, { text: 'Done' })
    }
    expect((await failing({ code: 'refused', status: 403 })).status).toBe(409)
    expect((await failing({ code: 'unreachable', status: null })).status).toBe(502)
  })
})
