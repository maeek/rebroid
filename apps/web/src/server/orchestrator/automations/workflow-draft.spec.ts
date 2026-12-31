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

  it('releases the slot if opening the upstream stream fails', async () => {
    upstream.mockRejectedValueOnce(new Error('offline'))
    await expect(openWorkflowDraft('owner-a', input)).rejects.toThrow('offline')
    await (await openWorkflowDraft('owner-a', input)).cancel()
  })
})
