import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { toast } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { createRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { plainConnectionAccess } from '@/shared/testing/connection-access'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewRemoteDesktop } from '../preview-data'
import { NewRemoteDesktopPage } from './new-remote-desktop-page'
import type { Streamed } from '@/shared/model/streamed'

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
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/server/orchestrator/remote-desktops/actions', () => ({ createRemoteDesktopAction: vi.fn() }))

const show = (available: Streamed<boolean> = { value: true }) =>
  render(
    <TooltipProvider>
      <NewRemoteDesktopPage
        available={available}
        ownMachines={{ value: [] }}
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
const field = (name: RegExp) => screen.getByRole('textbox', { name })
const type = (name: RegExp, value: string) => fireEvent.change(field(name), { target: { value } })
const chooseNewSignIn = async () => {
  fireEvent.click(screen.getByRole('combobox', { name: 'Sign-in' }))
  const option = await screen.findByRole('option', { name: 'New sign-in' })
  fireEvent.pointerDown(option, { pointerType: 'mouse' })
  fireEvent.click(option)
}
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Add remote desktop' }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getBff).mockResolvedValue({ signIns: [] })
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

  fireEvent.click(screen.getByRole('radio', { name: 'Pink' }))
  submit()
  await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/machines/remote/${previewRemoteDesktop.id}`))
  expect(createRemoteDesktopAction).toHaveBeenCalledExactlyOnceWith({
    protocol: 'ssh',
    host: 'pc.example.com',
    port: 22,
    name: 'Office',
    color: 'pink',
    ...plainConnectionAccess
  })
})

it('asks for a password only when somebody saves a sign-in', async () => {
  show()
  expect(screen.queryByLabelText(/^Password/)).toBeNull()
  await chooseNewSignIn()
  submit()
  expect(screen.getByText('Enter the user name.')).toBeInTheDocument()
  expect(screen.getByText('Enter the password.')).toBeInTheDocument()
  expect(sendBff).not.toHaveBeenCalled()
})

it('saves a new sign-in once, also when the entry is refused at first', async () => {
  vi.mocked(sendBff).mockResolvedValue({
    id: 'sign-in-1',
    name: 'anna',
    username: 'anna',
    domain: '',
    secret: 'password'
  })
  vi.mocked(createRemoteDesktopAction).mockResolvedValueOnce(actionError({ code: 'conflict', message: 'Refused.' }))
  show()
  type(/^Address/, 'office.example.com')
  await chooseNewSignIn()
  type(/^User name/, 'anna')
  fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'test-password' } })
  submit()
  await waitFor(() =>
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: 'The remote desktop was not added', variant: 'danger' })
    )
  )
  submit()
  await waitFor(() => expect(router.push).toHaveBeenCalled())

  expect(sendBff).toHaveBeenCalledExactlyOnceWith('/api/bff/saved-sign-ins', {
    name: 'anna',
    username: 'anna',
    domain: '',
    secret: { type: 'password', password: 'test-password' }
  })
  expect(createRemoteDesktopAction).toHaveBeenLastCalledWith(expect.objectContaining({ signInId: 'sign-in-1' }))
  expect(JSON.stringify(vi.mocked(createRemoteDesktopAction).mock.calls)).not.toContain('test-password')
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
  await waitFor(() =>
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: 'The remote desktop was not added', variant: 'danger' })
    )
  )
  expect(field(/^Address/)).toHaveValue('office.example.com')
  expect(router.push).not.toHaveBeenCalled()
})

it('can still add one while nothing can connect, and says so', () => {
  show({ value: false })
  expect(screen.getByText('Remote desktops cannot be opened')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add remote desktop' })).toBeEnabled()
})

it('keeps what was typed when the answer about the relay comes later', async () => {
  const relay = Promise.withResolvers<boolean>()
  show({ pending: relay.promise })
  type(/^Address/, 'office.example.com')
  await act(async () => relay.resolve(false))
  expect(screen.getByText('Remote desktops cannot be opened')).toBeInTheDocument()
  expect(field(/^Address/)).toHaveValue('office.example.com')
})
