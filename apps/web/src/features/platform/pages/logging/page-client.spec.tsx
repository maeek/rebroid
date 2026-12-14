import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { LoggingPageClient } from './page-client'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/platform/logging'
}))
vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn() }))

describe('Logging page', () => {
  beforeEach(() => {
    vi.mocked(sendBff).mockResolvedValue({ level: 'debug', startupLevel: 'info' })
  })

  it('explains the chosen level and saves it', async () => {
    render(<LoggingPageClient initialSettings={{ level: 'info', startupLevel: 'warn' }} />)
    expect(screen.getByRole('radio', { name: 'Info' })).toBeChecked()
    expect(screen.getByText(/Services start at Warnings, set by REBROID_LOG_LEVEL/)).toBeVisible()

    fireEvent.click(screen.getByRole('radio', { name: 'Debug' }))
    expect(screen.getByText(/Also every request/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }))

    await waitFor(() => expect(sendBff).toHaveBeenCalledWith('/api/bff/platform/logging', { level: 'debug' }, 'PATCH'))
  })

  it('keeps the control read-only while loading', () => {
    render(
      <LoggingPageClient
        initialSettings={{ level: 'info', startupLevel: 'info' }}
        loading
      />
    )
    expect(screen.getByRole('region', { name: 'Log level' })).toBeVisible()
    expect(screen.queryByRole('radio')).toBeNull()
  })
})
