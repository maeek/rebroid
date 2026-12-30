// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewPoolReads } from './inventory-preview'
import { StoragePoolsPageClient } from './storage-pools-page-client'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/admin/virtual-machines/storage-pools',
  useRouter: () => ({ push: vi.fn(), refresh, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))

const actions = vi.hoisted(() => ({
  createStoragePoolAction: vi.fn(),
  activateStoragePoolAction: vi.fn(),
  deactivateStoragePoolAction: vi.fn(),
  setStoragePoolAutostartAction: vi.fn(),
  removeStoragePoolAction: vi.fn()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/storage-pool-actions', () => actions)

const created = {
  ok: true,
  data: { host: {}, pool: { name: 'images' } },
  requestId: 'r'
}

const open = () => {
  render(<StoragePoolsPageClient source={{ value: { ok: true, data: previewPoolReads } }} />, {
    wrapper: QueryClientWrapper
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add storage' }))
  return screen.findByRole('dialog')
}

const fill = (name: string, path: string) => {
  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: name } })
  fireEvent.change(screen.getByRole('textbox', { name: /^Target path/ }), { target: { value: path } })
}

beforeEach(() => {
  vi.clearAllMocks()
  actions.createStoragePoolAction.mockResolvedValue(created)
})

describe('AddPoolDialog', () => {
  it('keeps submit disabled until the name and path are valid, and says what is wrong', async () => {
    await open()
    const submit = screen.getByRole('button', { name: 'Add storage' })
    expect(submit.hasAttribute('disabled')).toBe(true)

    fill('bad/name', 'relative')
    fireEvent.blur(screen.getByRole('textbox', { name: /^Name/ }))
    fireEvent.blur(screen.getByRole('textbox', { name: /^Target path/ }))
    expect(screen.getByText(/Use letters, digits, dots/)).toBeTruthy()
    expect(screen.getByText('The path must start with /.')).toBeTruthy()
    expect(submit.hasAttribute('disabled')).toBe(true)

    fill('images', '/a/../b')
    expect(screen.getByText(/cannot contain “..” segments/)).toBeTruthy()

    fill('images', '/var/lib/images')
    expect(submit.hasAttribute('disabled')).toBe(false)
  })

  it('creates the pool on the first connected host with autostart and start on, then refreshes', async () => {
    await open()
    fill(' images ', ' /var/lib/images ')
    fireEvent.click(screen.getByRole('button', { name: 'Add storage' }))

    await waitFor(() => expect(actions.createStoragePoolAction).toHaveBeenCalledTimes(1))
    const [hostId, input] = actions.createStoragePoolAction.mock.calls[0] as [string, unknown]
    expect(hostId).toBe('local')
    expect(input).toEqual({ name: 'images', type: 'dir', path: '/var/lib/images', autostart: true, start: true })
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it('sends the switches as set', async () => {
    await open()
    fill('images', '/var/lib/images')
    fireEvent.click(screen.getByRole('switch', { name: 'Autostart' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Start now' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add storage' }))

    await waitFor(() => expect(actions.createStoragePoolAction).toHaveBeenCalled())
    expect(actions.createStoragePoolAction.mock.calls[0][1]).toMatchObject({ autostart: false, start: false })
  })

  it('shows a name already in use on the name field', async () => {
    actions.createStoragePoolAction.mockResolvedValue({
      ok: false,
      error: { code: 'conflict', status: 409, message: 'Conflict.', requestId: 'r' }
    })
    await open()
    fill('images', '/var/lib/images')
    fireEvent.click(screen.getByRole('button', { name: 'Add storage' }))

    expect(await screen.findByText('This host already has storage with this name.')).toBeTruthy()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('shows another failure as a notice and keeps the dialog open', async () => {
    actions.createStoragePoolAction.mockResolvedValue({
      ok: false,
      error: {
        code: 'upstream_error',
        status: 502,
        message: 'The host could not complete the operation.',
        requestId: 'req-7'
      }
    })
    const dialog = await open()
    fill('images', '/var/lib/images')
    fireEvent.click(screen.getByRole('button', { name: 'Add storage' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      /The host could not complete the operation\..*req-7/
    )
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
})
