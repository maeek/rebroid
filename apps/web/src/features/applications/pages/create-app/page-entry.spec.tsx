import { describe, expect, it, vi } from 'vitest'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { CreateAppPageEntry } from './page-entry'

const { getCurrentUserContext } = vi.hoisted(() => ({ getCurrentUserContext: vi.fn() }))

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { loadMessages } = await import('@/i18n/load-messages')
  return {
    getTranslations: (namespace?: string) =>
      Promise.resolve(createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: namespace as never }))
  }
})
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`Redirect to ${path}`)
  }
}))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext }))

describe('app creation and device registration', () => {
  it('opens app creation for an account that may create apps', async () => {
    getCurrentUserContext.mockResolvedValue({
      permissions: { 'applications:create': true }
    })

    expect((await CreateAppPageEntry()).type).toBe(OrchestratorPageBoundary)
  })

  it('keeps app creation closed to operators who can only enroll devices', async () => {
    getCurrentUserContext.mockResolvedValue({ permissions: { 'devices:enroll-external': true } })

    await expect(CreateAppPageEntry()).rejects.toThrow('Redirect to /machines')
  })
})
