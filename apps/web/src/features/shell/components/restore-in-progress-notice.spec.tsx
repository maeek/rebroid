import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { RestoreInProgressNotice } from './restore-in-progress-notice'

vi.mock('@/hooks/use-polling-query', () => ({ usePollingQuery: vi.fn() }))

const polled = (data: unknown, error?: unknown) =>
  vi.mocked(usePollingQuery).mockReturnValue({ data, error } as ReturnType<typeof usePollingQuery>)

describe('RestoreInProgressNotice', () => {
  it('warns every signed-in console while a restore stops devices and restarts Rebroid', () => {
    polled({ state: 'quiescing' })
    const { rerender } = render(<RestoreInProgressNotice polling />)
    expect(screen.getByText('Rebroid is restoring a backup')).toBeInTheDocument()
    expect(screen.getByText(/signs everyone out/)).toBeInTheDocument()
    expect(vi.mocked(usePollingQuery).mock.calls[0]?.[0]).toBe('shell:restore-status')

    polled({ state: 'restarting' }, new Error('offline'))
    rerender(<RestoreInProgressNotice polling />)
    expect(screen.getByText('Rebroid is restoring a backup')).toBeInTheDocument()
  })

  it('stays out of the way otherwise', () => {
    for (const data of [undefined, { state: 'idle' }, { state: 'preflight' }]) {
      polled(data)
      const { container, unmount } = render(<RestoreInProgressNotice polling />)
      expect(container).toBeEmptyDOMElement()
      unmount()
    }
  })
})
