import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Notice } from '@/components/ui/notice'

describe('Notice retry', () => {
  it('shows a pending Try again action', () => {
    const onRetry = vi.fn()
    const { rerender } = render(
      <Notice
        tone='warning'
        title='Could not load'
        retry={{ pending: false, onRetry }}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledOnce()

    rerender(
      <Notice
        tone='warning'
        title='Could not load'
        retry={{ pending: true, onRetry }}
      />
    )
    expect(screen.getByRole('button', { name: 'Retrying…' })).toBeDisabled()
  })

  it('places a plain retry button in the notice body', () => {
    const onRetry = vi.fn()
    render(
      <Notice
        tone='warning'
        title='Choices unavailable'
        retry={{ onRetry, label: 'Retry', variant: 'outline', placement: 'body' }}
      />
    )

    const button = screen.getByRole('button', { name: 'Retry' })
    expect(button).toHaveAttribute('type', 'button')
    expect(button).not.toHaveAttribute('aria-busy')
    fireEvent.click(button)
    expect(onRetry).toHaveBeenCalledOnce()
  })
})
