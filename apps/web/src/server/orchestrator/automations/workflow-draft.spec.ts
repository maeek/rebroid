import { beforeEach, describe, expect, it, vi } from 'vitest'
import { consumeRateLimit } from '@/server/rate-limit/in-memory'
import { orchestratorAutomationsClient } from './client'
import { openWorkflowDraft } from './workflow-draft'

vi.mock('./client', () => ({ orchestratorAutomationsClient: { draftYamlStream: vi.fn() } }))
vi.mock('@/server/rate-limit/in-memory', () => ({ consumeRateLimit: vi.fn() }))

const input = { prompt: 'Open the home screen.' }
const upstream = vi.mocked(orchestratorAutomationsClient.draftYamlStream)
const allowed = vi.mocked(consumeRateLimit)

describe('workflow draft admission', () => {
  beforeEach(() => {
    allowed.mockReturnValue(true)
    upstream.mockImplementation(() => Promise.resolve(new Response(new ReadableStream())))
  })

  it('holds the account slot until the stream ends or is cancelled', async () => {
    const stream = await openWorkflowDraft('owner-a', input)
    await expect(openWorkflowDraft('owner-a', input)).rejects.toMatchObject({ status: 429 })
    await (await openWorkflowDraft('owner-b', input)).cancel()
    expect(allowed).toHaveBeenNthCalledWith(1, 'workflow-draft:owner-a', 10, 900_000)
    await stream.cancel()
    upstream.mockResolvedValueOnce(new Response('complete'))
    expect(await new Response(await openWorkflowDraft('owner-a', input)).text()).toBe('complete')
    await (await openWorkflowDraft('owner-a', input)).cancel()
  })

  it('checks the usage budget before contacting the provider', async () => {
    allowed.mockReturnValue(false)
    await expect(openWorkflowDraft('owner-a', input)).rejects.toMatchObject({ status: 429 })
    expect(upstream).not.toHaveBeenCalled()
  })

  it('releases the slot if opening the upstream stream fails', async () => {
    upstream.mockRejectedValueOnce(new Error('offline'))
    await expect(openWorkflowDraft('owner-a', input)).rejects.toThrow('offline')
    await (await openWorkflowDraft('owner-a', input)).cancel()
  })

  it('shares the account slot with separately loaded module copies', async () => {
    const stream = await openWorkflowDraft('owner-a', input)
    vi.resetModules()
    const copy = await import('./workflow-draft')
    expect(copy.openWorkflowDraft).not.toBe(openWorkflowDraft)
    await expect(copy.openWorkflowDraft('owner-a', input)).rejects.toMatchObject({ status: 429 })
    await stream.cancel()
  })
})
