import { useState } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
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

  it('shows structured lines with their source and level, and filters them by source', async () => {
    const entries = [
      {
        text: '{"level":30,"time":1,"service":"orchestrator","msg":"ready","port":4100}',
        stream: 'stdout' as const,
        timestamp: '2026-12-14T18:33:14.000Z'
      },
      { text: '{"level":50,"service":"web","msg":"page failed"}', stream: 'stdout' as const, timestamp: null },
      { text: 'plain text', stream: 'stdout' as const, timestamp: null }
    ]
    render(
      <LogsConsole
        emptyMessage='No logs'
        log={{ collectedAt: '2026-12-14T18:34:00Z', entries }}
      />
    )
    const output = screen.getByLabelText('Log output')
    const row = (text: string) =>
      within(output).getByText((_, element) =>
        Boolean(element?.hasAttribute('data-line') && element.textContent.endsWith(text))
      )
    expect(row('orchestrator INFO  ready  port=4100')).toBeVisible()
    const failure = row('web          ERROR page failed')
    expect(failure).toHaveAttribute('data-severity', 'error')
    expect(row('plain text')).toBeVisible()
    expect(screen.getByText('3 lines')).toBeVisible()

    fireEvent.click(screen.getByRole('combobox', { name: 'Log source' }))
    const web = await screen.findByRole('option', { name: 'web · 1' })
    fireEvent.pointerDown(web, { pointerType: 'mouse' })
    fireEvent.click(web)
    await waitFor(() => expect(screen.getByText('1 of 3 lines')).toBeVisible())
    expect(output).toHaveTextContent('page failed')
    expect(output).not.toHaveTextContent('plain text')
  })

  it('confirms a requested refresh only when fresh logs arrive', () => {
    const Harness = () => {
      const [pending, setPending] = useState(false)
      const [result, setResult] = useState({ log: { collectedAt: '2026-11-08T10:00:00Z', output: 'old' }, ok: true })
      return (
        <>
          <LogsConsole
            refresh={{
              refreshing: pending,
              result: { version: result.log, succeeded: result.ok },
              onRefresh: () => setPending(true)
            }}
            emptyMessage='No logs'
            log={result.log}
          />
          <button
            onClick={() => {
              setResult(current => ({ ...current, ok: false }))
              setPending(false)
            }}
          >
            Fail
          </button>
          <button
            onClick={() => {
              setResult({ log: { collectedAt: '2026-11-08T10:01:00Z', output: 'new' }, ok: true })
              setPending(false)
            }}
          >
            Complete
          </button>
        </>
      )
    }
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    fireEvent.click(screen.getByRole('button', { name: 'Fail' }))
    expect(screen.getByRole('button', { name: 'Refresh' })).not.toHaveAttribute('data-feedback')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }))
    expect(screen.getByRole('button', { name: 'Refresh' })).toHaveAttribute('data-feedback', 'success')
  })

  it('preserves refresh controls and keeps following output opt-in', () => {
    const refresh = vi.fn()
    const { rerender } = render(
      <LogsConsole
        refresh={{ onRefresh: refresh }}
        emptyMessage='No logs'
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(refresh).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Copy' })).toBeDisabled()
    const output = screen.getByLabelText('Log output')
    output.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
      if (typeof options === 'object') output.scrollTop = options.top ?? 0
    })
    Object.defineProperty(output, 'scrollHeight', { configurable: true, value: 480 })
    rerender(
      <LogsConsole
        emptyMessage='No logs'
        log={{ collectedAt: '2026-11-08', output: 'first' }}
      />
    )
    expect(output.scrollTop).toBe(0)
    expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Copy' })).toBeEnabled()
    rerender(
      <LogsConsole
        output={{ follow: true }}
        emptyMessage='No logs'
        log={{ collectedAt: '2026-11-08', output: 'second' }}
      />
    )
    expect(output.scrollTop).toBe(480)
    output.scrollTop = 12
    rerender(
      <LogsConsole
        emptyMessage='No logs'
        log={{ collectedAt: '2026-11-08', output: 'third' }}
      />
    )
    expect(output.scrollTop).toBe(12)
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

  it('filters lines by stream and shows recorded times', () => {
    render(
      <LogsConsole
        emptyMessage='No logs'
        log={{
          collectedAt: '2026-11-08T10:00:05Z',
          entries: [
            { stream: 'stdout', timestamp: '2026-11-08T10:00:00.250Z', text: 'servicemanager started' },
            { stream: 'stderr', timestamp: '2026-11-08T10:00:01Z', text: 'could not open /dev/hwbinder' }
          ]
        }}
      />
    )
    const output = screen.getByLabelText('Log output')
    expect(within(output).getByText('could not open /dev/hwbinder')).toBeVisible()
    expect(within(output).getByTitle('2026-11-08T10:00:00.250Z')).toHaveTextContent(/\.250$/)

    fireEvent.click(screen.getByRole('button', { name: 'stderr 1' }))
    expect(screen.getByRole('button', { name: 'stderr 1' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(output).queryByText('could not open /dev/hwbinder')).toBeNull()
    expect(screen.getByText('1 of 2 lines')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Timestamps' }))
    expect(within(output).queryByTitle('2026-11-08T10:00:00.250Z')).toBeNull()
  })

  it('downloads the visible text', () => {
    const createObjectURL = vi.fn(() => 'blob:logs')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    render(
      <LogsConsole
        output={{ downloadName: 'runtime-logs.txt' }}
        emptyMessage='No logs'
        log={{ collectedAt: '2026-11-08', output: '\u001b[31mfailed\u001b[0m' }}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Download' }))
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(click.mock.contexts[0]).toHaveProperty('download', 'runtime-logs.txt')
    click.mockRestore()
  })

  it('draws only the lines in view of a long log and still finds every match', async () => {
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(420)
    const row = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(21)
    onTestFinished(() => {
      height.mockRestore()
      row.mockRestore()
    })
    render(
      <LogsConsole
        emptyMessage='No logs'
        log={{
          collectedAt: '2026-12-15',
          output: Array.from({ length: 5_000 }, (_, index) => `line ${index}`).join('\n')
        }}
      />
    )
    const output = screen.getByLabelText('Log output')
    expect(within(output).getAllByText(/^line \d+$/).length).toBeLessThan(100)
    expect(screen.getByText('5,000 lines')).toBeVisible()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search logs' }), { target: { value: 'line 4999' } })
    expect(await screen.findByText('1 of 1')).toBeVisible()
  })
})
