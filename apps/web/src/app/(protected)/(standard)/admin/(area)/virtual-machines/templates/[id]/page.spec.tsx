import type { ReactElement } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TemplateEditorPage } from '@/features/virtual-machines/provisioning/template-editor-page'
import { PublicActionError } from '@/server/errors/public-action-error'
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

it('opens the editor with the template', async () => {
  const page = await open()
  expect(page.type).toBe(TemplateEditorPage)
  expect(page.props).toEqual({
    template: { name: 'Desktop' },
    hosts: { value: { ok: true, data: [{ id: 'lab-1', name: 'Lab', connected: true }] } }
  })
})

it('opens the editor of a template whose agents cannot be read', async () => {
  vi.mocked(readHosts).mockRejectedValue(new OrchestratorRequestError('Down', 503, 'r1'))
  expect((await open()).props).toMatchObject({ template: { name: 'Desktop' }, hosts: { value: { ok: false } } })
})

it('is not found for a deleted template or an address that is not valid', async () => {
  vi.mocked(readMachineTemplate).mockRejectedValue(new OrchestratorRequestError('Not found', 404, 'r1'))
  await expect(open()).rejects.toThrow('not-found')
  vi.mocked(readMachineTemplate).mockRejectedValue(
    new PublicActionError('Invalid template.', { code: 'validation', status: 400 })
  )
  await expect(open('nope')).rejects.toThrow('not-found')
})

it('says so when the orchestrator does not answer', async () => {
  vi.mocked(readMachineTemplate).mockRejectedValue(new OrchestratorRequestError('Down', 503, 'r1'))
  expect((await open()).type).toBe(PlatformRouteUnavailable)
})
