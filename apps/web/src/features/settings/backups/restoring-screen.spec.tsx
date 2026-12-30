import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RestoringScreen } from './restoring-screen'
import type { RestoreApi } from './model/restore-api'
import type { RestoreObservation } from './model/restore-progress'

const observing = (...seen: RestoreObservation[]) => {
  const observe = vi.fn<RestoreApi['observe']>()
  for (const observation of seen) observe.mockResolvedValueOnce(observation)
  observe.mockResolvedValue(seen.at(-1)!)
  return observe
}

const renderScreen = (observe: RestoreApi['observe']) => {
  const onBack = vi.fn()
  const onBlockedClose = vi.fn()
  render(
    <RestoringScreen
      observe={observe}
      intervalMs={1}
      onBack={onBack}
      onBlockedClose={onBlockedClose}
    />
  )
  return { onBack, onBlockedClose }
}

describe('RestoringScreen', () => {
  it('waits through the restart, checking web health, then sends the user to sign in', async () => {
    const observe = observing(
      { kind: 'status', status: { state: 'quiescing' } },
      { kind: 'status', status: { state: 'restarting' } },
      { kind: 'unreachable' },
      { kind: 'signed-out' }
    )
    const { onBack } = renderScreen(observe)

    expect(screen.getByRole('heading', { name: 'Restoring backup' })).toBeInTheDocument()
    await waitFor(() => expect(onBack).toHaveBeenCalledOnce())
    expect(observe.mock.calls.map(([phase]) => phase)).toEqual(['quiescing', 'quiescing', 'restarting', 'restarting'])
  })

  it('explains an abandoned restore and lets the user return', async () => {
    const { onBack, onBlockedClose } = renderScreen(
      observing({
        kind: 'status',
        status: {
          state: 'idle',
          blockedBy: {
            machine: { kind: 'android', id: 'pixel', name: 'Pixel' },
            message: 'It did not stop.',
            notRestarted: []
          }
        }
      })
    )

    expect(await screen.findByText('Restore stopped')).toBeInTheDocument()
    expect(screen.getByText(/Pixel: It did not stop\./)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to backups' }))
    expect(onBlockedClose).toHaveBeenCalled()
    expect(onBack).not.toHaveBeenCalled()
  })

  it('names the stopped machines an abandoned restore could not start again', async () => {
    renderScreen(
      observing({
        kind: 'status',
        status: {
          state: 'idle',
          blockedBy: {
            machine: { kind: 'container-workspace', id: 'pixel', name: 'Pixel' },
            message: 'It did not stop.',
            notRestarted: [
              { kind: 'android', id: 'signal', name: 'Signal', message: 'Open device limit reached (1/1).' }
            ]
          }
        }
      })
    )

    expect(await screen.findByText('Restore stopped')).toBeInTheDocument()
    expect(screen.getByText(/Some stopped machines could not be started again/)).toBeInTheDocument()
    expect(screen.getByText('Signal')).toBeInTheDocument()
    expect(screen.getByText(/Open device limit reached \(1\/1\)\./)).toBeInTheDocument()
  })
})
