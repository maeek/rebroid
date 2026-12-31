// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { createVirtualMachineFromTemplateAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { actionError } from '@/shared/actions/action-result'
import { TemplateGallery } from './template-gallery'
import { machineTemplatesQueryKey } from './use-machine-templates'
import type { VirtualMachineTemplate, VirtualMachineTemplateList } from '@/shared/contracts/virtual-machines'
import type { PageRead } from '@/shared/model/streamed'

vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/machines/new/vm',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/provisioning-actions', () => ({
  createVirtualMachineFromTemplateAction: vi.fn()
}))

const template = {
  id: 'template-1',
  name: 'Lab',
  description: '',
  maxPerUser: null,
  ownedByCaller: 0,
  enabled: true,
  hostId: 'local',
  summary: { osPreset: 'ubuntu', vcpus: 2, memoryMib: 4096, diskSource: 'none', diskBytes: null }
} as unknown as VirtualMachineTemplate

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(createVirtualMachineFromTemplateAction).mockResolvedValue(
    actionError({ code: 'conflict', message: 'x' }) as never
  )
})

it('shows the templates seen last, and creates a machine only from the current one', async () => {
  const client = new QueryClient()
  client.setQueryData(machineTemplatesQueryKey, { templates: [template] })
  const late = Promise.withResolvers<PageRead<VirtualMachineTemplateList>>()
  render(
    <QueryClientProvider client={client}>
      <TemplateGallery
        source={{ pending: late.promise }}
        isAdmin
        mayStart
      />
    </QueryClientProvider>
  )
  expect(screen.getByRole('link', { name: /From scratch/ })).toHaveAttribute('href', '/machines/new/vm/custom')
  fireEvent.click(screen.getByRole('button', { name: /Lab/ }))
  await screen.findByRole('dialog')
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Mine' } })
  expect(screen.getByRole('button', { name: 'Create machine' })).toBeDisabled()

  await act(async () => late.resolve({ ok: true, data: { templates: [{ ...template, name: 'Lab 2' }] } }))
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Mine')
  expect(screen.getByRole('dialog', { name: 'Create from Lab 2' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Create machine' })).toBeEnabled()
})
