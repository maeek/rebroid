import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { updateZoneAction } from '@/server/orchestrator/zones/actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { ZonePageClient } from './zone-page-client'
import type { ZoneDirectory } from '@/shared/contracts/zones'

vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() })
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), toastFailure: vi.fn() }))
vi.mock('@/server/orchestrator/zones/actions', () => ({ updateZoneAction: vi.fn(), deleteZoneAction: vi.fn() }))

const members = { everyone: false, userIds: [], groupIds: [] }
const directory: ZoneDirectory = {
  zones: [
    { ...members, id: 'default', name: 'Default', enabled: true, everyone: true, hostIds: ['local'] },
    { ...members, id: 'lab', name: 'Lab', enabled: true, hostIds: ['lab-1'], userIds: ['anna'] }
  ],
  hosts: [
    { id: 'local', name: 'This host' },
    { id: 'lab-1', name: 'lab-1' }
  ],
  people: [{ id: 'anna', name: 'Anna', username: 'anna', groupIds: [], administrator: false, disabled: false }],
  groups: []
}
const renderZone = (zoneId: string) =>
  render(
    <ZonePageClient
      zoneId={zoneId}
      directory={directory}
    />,
    { wrapper: QueryClientWrapper }
  )
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(updateZoneAction).mockResolvedValue(actionOk(directory.zones[1]))
})

it('saves at once what takes nothing from anybody', async () => {
  renderZone('lab')
  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'Studio' } })
  save()
  await waitFor(() => expect(updateZoneAction).toHaveBeenCalledWith(expect.objectContaining({ name: 'Studio' })))
})

it('names who loses which agent before it saves', async () => {
  renderZone('lab')
  fireEvent.click(screen.getByRole('switch'))
  save()
  const dialog = await screen.findByRole('dialog', { name: 'Change Lab?' })
  expect(within(dialog).getByRole('list', { name: 'Lost access' })).toHaveTextContent('lab-1Anna')
  expect(updateZoneAction).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
  await waitFor(() => expect(updateZoneAction).toHaveBeenCalledWith(expect.objectContaining({ enabled: false })))
})

it('offers no way to delete the default zone', () => {
  renderZone('default')
  expect(screen.queryByRole('button', { name: 'Delete zone' })).toBeNull()
})
