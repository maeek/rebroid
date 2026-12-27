// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { createVirtualMachineFromTemplateAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { actionError } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { TemplateGallery } from './template-gallery'
import type { VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'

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

const open = async (mayStart: boolean) => {
  render(
    <TemplateGallery
      initial={{ templates: [template] }}
      isAdmin={false}
      mayStart={mayStart}
    />,
    { wrapper: QueryClientWrapper }
  )
  fireEvent.click(screen.getByRole('button', { name: /Lab/ }))
  await screen.findByRole('dialog')
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(createVirtualMachineFromTemplateAction).mockResolvedValue(
    actionError({ code: 'conflict', message: 'x' }) as never
  )
})

it.each([
  ['offers to start the machine', true],
  ['creates the machine off, without the permission to start it', false]
])('%s', async (_name, mayStart) => {
  await open(mayStart)
  expect(screen.queryAllByRole('switch', { name: 'Start after creating' })).toHaveLength(mayStart ? 1 : 0)
  fireEvent.click(screen.getByRole('button', { name: 'Create machine' }))
  await waitFor(() =>
    expect(createVirtualMachineFromTemplateAction).toHaveBeenCalledWith(
      template.id,
      expect.objectContaining({ start: mayStart })
    )
  )
})
