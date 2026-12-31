import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { DockerOperationLimitsSection } from './docker-operation-limits-section'

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  send: vi.fn(),
  replaceData: vi.fn(),
  toast: vi.fn()
}))
vi.mock('@/hooks/use-polling-query', () => ({ usePollingQuery: mocks.query }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: mocks.send }))
vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast }))

const limits = {
  maxConcurrentReads: 8,
  maxConcurrentLongOperations: 4,
  slowRequestWarningMs: 5000,
  longOperationTimeoutMs: 1_800_000
}
const openEditor = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Edit limits' }))
  expect(screen.getByRole('dialog', { name: 'Edit operation limits' })).toBeVisible()
}

describe('Docker operation limits', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.query.mockReturnValue({
      data: limits,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
      replaceData: mocks.replaceData
    })
    mocks.replaceData.mockResolvedValue(limits)
  })

  it('summarises the saved limits with Polish plural forms', () => {
    renderWithLocale(<DockerOperationLimitsSection onSaved={vi.fn()} />, 'pl')
    expect(screen.getByText('8 odczytów')).toBeVisible()
    expect(screen.getByText('4 operacje')).toBeVisible()
    expect(screen.getByText('5 sekund')).toBeVisible()
    expect(screen.getByText('30 minut')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Edytuj limity' })).toBeEnabled()
  })

  it('keeps loading inert and prevents closing during a save', async () => {
    const view = render(
      <DockerOperationLimitsSection
        loading
        onSaved={vi.fn()}
      />
    )
    expect(screen.getByRole('button', { name: 'Edit limits' })).toBeDisabled()
    expect(mocks.query).toHaveBeenLastCalledWith('docker:operation-limits', expect.any(Function), {
      intervalMs: null,
      enabled: false
    })
    view.rerender(<DockerOperationLimitsSection onSaved={vi.fn()} />)
    let resolveSave: ((value: typeof limits) => void) | undefined
    mocks.send.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveSave = resolve
        })
    )
    openEditor()
    fireEvent.change(screen.getByLabelText('Concurrent reads'), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save limits' }))
    expect(screen.getByRole('button', { name: 'Saving…' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeVisible()
    resolveSave?.({ ...limits, maxConcurrentReads: 12 })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
