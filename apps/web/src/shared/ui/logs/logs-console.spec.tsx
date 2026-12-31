import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { LogsConsole } from './logs-console'

describe('LogsConsole', () => {
  it('shows ANSI styles and copies the visible text without terminal controls', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(
      <LogsConsole
        emptyMessage='No logs'
        log={{
          collectedAt: '2026-11-08',
          output: '\u001b[1;32mReady\u001b[0m\r\n\u001b[2K\u001b]8;;https://example.com\u0007<img>\u001b]8;;\u0007'
        }}
      />
    )
    const output = screen.getByLabelText('Log output')
    const ready = within(output).getByText('Ready', { exact: true })
    expect(ready.style.color).not.toBe('')
    expect(ready.style.fontWeight).toBe('bold')
    expect(output.textContent).toBe('Ready<img>')
    expect(screen.getByText('2 lines')).toBeVisible()
    expect(within(output).queryByRole('link')).not.toBeInTheDocument()
    expect(within(output).queryByRole('img', { hidden: true })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Ready\n<img>'))
  })

  it('finds matches, steps through them and toggles wrapping', () => {
    render(
      <LogsConsole
        emptyMessage='No logs'
        log={{ collectedAt: '2026-11-08', output: 'boot ok\nerror: disk\nretry\nERROR again\n' }}
      />
    )
    expect(screen.getByText('4 lines')).toBeVisible()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search logs' }), { target: { value: 'error' } })
    const output = screen.getByLabelText('Log output')
    const marks = () => within(output).getAllByText(/^error$/i, { selector: 'mark' })
    expect(marks()).toHaveLength(2)
    expect(marks()[0]).toHaveAttribute('data-current', 'true')
    expect(screen.getByText('1 of 2')).toBeVisible()
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search logs' }), { key: 'Enter' })
    expect(screen.getByText('2 of 2')).toBeVisible()
    expect(marks()[1]).toHaveAttribute('data-current', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Previous match' }))
    expect(screen.getByText('1 of 2')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Wrap' }))
    expect(screen.getByRole('button', { name: 'Wrap' })).toHaveAttribute('aria-pressed', 'true')
  })
})
