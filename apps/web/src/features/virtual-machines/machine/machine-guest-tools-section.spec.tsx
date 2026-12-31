// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { MachineGuestToolsSection } from './machine-guest-tools-section'
import type { MachineGuestTools } from '@rebroid/core/virtual-machines/guest-tools'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))

const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const url = `/api/bff/virtual-machines/machines/lab-1/${uuid}/guest-tools`
const tools = [
  { id: 'old', name: 'virtio-win-0.1.285.iso' },
  { id: 'new', name: 'virtio-win-0.1.302.iso' }
]
const show = (answer: Partial<MachineGuestTools>, isAdmin = false) => {
  vi.mocked(getBff).mockResolvedValue({ tools, inserted: null, replacesDisc: false, ...answer })
  render(
    <MachineGuestToolsSection
      hostId='lab-1'
      uuid={uuid}
      state='running'
      current
      isAdmin={isAdmin}
    />,
    { wrapper: QueryClientWrapper }
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(sendBff).mockResolvedValue({ appliesAt: 'now' })
})

describe('the guest tools of a machine', () => {
  it('ejects the disc that is in', async () => {
    show({ inserted: { id: 'new', appliesAt: 'now' } })
    expect(await screen.findByText(/^virtio-win-0\.1\.302\.iso is in the CD drive/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Insert' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Eject' }))
    await waitFor(() => expect(sendBff).toHaveBeenCalledWith(url, {}, 'DELETE'))
  })
})
