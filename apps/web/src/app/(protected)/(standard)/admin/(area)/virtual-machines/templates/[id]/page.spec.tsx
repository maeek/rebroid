import type { ReactElement } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { readMachineTemplate } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { readHosts } from '@/server/orchestrator/virtual-machines/reads'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import VirtualMachineTemplatePage from './page'

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('not-found')
  }),
  unstable_rethrow: vi.fn()
}))
vi.mock('next-intl/server', () => ({ getTranslations: () => Promise.resolve((key: string) => key) }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/observability/logger', () => ({ logger: { warn: vi.fn() } }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/provisioning-reads', () => ({ readMachineTemplate: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/reads', () => ({ readHosts: vi.fn() }))
vi.mock('@/features/virtual-machines/provisioning/template-editor-page', () => ({ TemplateEditorPage: () => null }))

const open = async (id = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01') =>
  (await VirtualMachineTemplatePage({ params: Promise.resolve({ id }) })) as ReactElement<Record<string, unknown>>

beforeEach(() => {
  vi.mocked(readHosts).mockResolvedValue([{ id: 'lab-1', name: 'Lab', state: { state: 'connected' } }] as never)
  vi.mocked(readMachineTemplate).mockResolvedValue({ name: 'Desktop' } as never)
})

it('says so when the orchestrator does not answer', async () => {
  vi.mocked(readMachineTemplate).mockRejectedValue(new OrchestratorRequestError('Down', 503, 'r1'))
  expect((await open()).type).toBe(PlatformRouteUnavailable)
})
