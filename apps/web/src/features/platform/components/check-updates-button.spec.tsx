import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import { CheckUpdatesButton } from './check-updates-button'
import type { PlatformUpdateCheck } from '@/shared/contracts/platform'

vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const answer = (result: Partial<PlatformUpdateCheck>) =>
  vi
    .mocked(sendBff)
    .mockResolvedValue({ checked: 3, available: 0, failed: 0, notReached: 0, unavailableHosts: [], ...result })

beforeEach(() => vi.resetAllMocks())

it.each([
  ['containers', '/api/bff/platform/container-updates/check', '2 containers have an update'],
  ['images', '/api/bff/platform/image-updates/check', '2 images have an update']
] as const)('checks the %s and refreshes the list', async (resource, path, title) => {
  answer({ available: 2 })
  const onChecked = vi.fn()
  render(
    <CheckUpdatesButton
      resource={resource}
      onChecked={onChecked}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }))
  await waitFor(() => expect(onChecked).toHaveBeenCalledOnce())
  expect(sendBff).toHaveBeenCalledWith(path, {})
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title, variant: 'success' }))
})

it('does not call everything up to date when a part was not reached', async () => {
  answer({ notReached: 12 })
  render(
    <CheckUpdatesButton
      resource='images'
      onChecked={vi.fn()}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }))
  await waitFor(() =>
    expect(toast).toHaveBeenCalledWith({
      title: 'No update found',
      description: '12 images are left to check. Check again.',
      variant: 'warning'
    })
  )
})

it('waits for the list', () => {
  render(<CheckUpdatesButton resource='images' />)
  expect(screen.getByRole('button', { name: 'Check for updates' })).toBeDisabled()
})
