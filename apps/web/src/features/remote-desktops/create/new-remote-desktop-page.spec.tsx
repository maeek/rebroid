import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewRemoteDesktop } from '../preview-data'
import { NewRemoteDesktopPage } from './new-remote-desktop-page'

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/machines/new/remote',
  useRouter: () => router
}))
vi.mock('@/hooks/use-toast', async original => ({
  ...(await original<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))
vi.mock('@/server/orchestrator/remote-desktops/actions', () => ({ createRemoteDesktopAction: vi.fn() }))

const show = (available = true) =>
  render(
    <TooltipProvider>
      <NewRemoteDesktopPage available={available} />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
const field = (name: RegExp) => screen.getByRole('textbox', { name })
const type = (name: RegExp, value: string) => fireEvent.change(field(name), { target: { value } })
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Add remote desktop' }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(createRemoteDesktopAction).mockResolvedValue(actionOk(previewRemoteDesktop))
})

it('fills in the port and the name, saves them and opens the page of the new entry', async () => {
  show()
  expect(field(/^Port/)).toHaveValue('3389')
  fireEvent.click(screen.getByRole('radio', { name: 'SSH' }))
  expect(field(/^Port/)).toHaveValue('22')
  type(/^Address/, 'office.example.com')
  expect(field(/^Name/)).toHaveValue('office.example.com')
  type(/^Name/, 'Office')
  type(/^Address/, 'pc.example.com')
  expect(field(/^Name/)).toHaveValue('Office')

  submit()
  await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/machines/remote/${previewRemoteDesktop.id}`))
  expect(createRemoteDesktopAction).toHaveBeenCalledExactlyOnceWith({
    protocol: 'ssh',
    host: 'pc.example.com',
    port: 22,
    name: 'Office'
  })
})

it('asks for no credentials', () => {
  show()
  expect(screen.queryByLabelText(/password|user name/i)).toBeNull()
})

it('says what is wrong with a field once it should be saved, and saves nothing', () => {
  show()
  type(/^Address/, 'rdp://office')
  expect(field(/^Address/)).not.toBeInvalid()
  submit()
  expect(field(/^Address/)).toBeInvalid()
  expect(screen.getByText('Enter a host name or an IP address, without a port.')).toBeInTheDocument()
  expect(createRemoteDesktopAction).not.toHaveBeenCalled()
})

it('keeps the form and says why when it was not added', async () => {
  vi.mocked(createRemoteDesktopAction).mockResolvedValue(actionError({ code: 'conflict', message: 'Refused.' }))
  show()
  type(/^Address/, 'office.example.com')
  submit()
  expect(await screen.findByText('The remote desktop was not added')).toBeInTheDocument()
  expect(field(/^Address/)).toHaveValue('office.example.com')
  expect(router.push).not.toHaveBeenCalled()
})

it('can still add one while nothing can connect, and says so', () => {
  show(false)
  expect(screen.getByText('Remote desktops cannot be opened')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add remote desktop' })).toBeEnabled()
})
