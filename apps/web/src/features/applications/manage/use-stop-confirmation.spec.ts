// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { useStopConfirmation } from './use-stop-confirmation'

vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn() }))

const targets = [
  { id: 'temporary', name: 'Checkout' },
  { id: 'persistent', name: 'Inventory' },
  { id: 'unavailable', name: 'Returns' }
]

it('identifies affected targets in a mixed selection and discloses missing data', async () => {
  vi.mocked(sendBff).mockResolvedValue({ temporary: 'temporary-lost', persistent: 'persistent-kept' })
  const { result } = renderHook(() => useStopConfirmation(targets))
  expect(result.current.checking).toBe(true)
  await waitFor(() => expect(result.current.checking).toBe(false))
  expect(result.current.description).toMatch(/1 app will lose temporary profile data/)
  expect(result.current.details?.content).toContain('Checkout — Stopping deletes the temporary profile')
  expect(result.current.details?.content).toContain('Inventory — The persistent profile is kept')
  expect(result.current.details?.content).toContain('Returns — Rebroid could not confirm what will be kept')
})

it('allows an informed decision after the consequence check fails', async () => {
  vi.mocked(sendBff).mockRejectedValueOnce(new Error('Unavailable'))
  const { result } = renderHook(() => useStopConfirmation(targets.slice(0, 1)))
  await waitFor(() => expect(result.current.checking).toBe(false))
  expect(result.current.description).toContain('Temporary profile data may be lost.')
})
