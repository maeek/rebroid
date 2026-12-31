import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstallAppItem } from './install-app-item'
import { listenForPwaInstallPrompt, resetPwaInstallPromptForTests } from './pwa-install-prompt'

const offerInstall = (outcome: 'accepted' | 'dismissed' = 'accepted') => {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(() => Promise.resolve()),
    userChoice: Promise.resolve({ outcome })
  })
  act(() => {
    window.dispatchEvent(event)
  })
  return event
}

beforeEach(() => {
  resetPwaInstallPromptForTests()
  window.localStorage.clear()
  listenForPwaInstallPrompt()
})

afterEach(() => window.localStorage.clear())

it('holds back the browser banner and installs from the shell item', async () => {
  render(<InstallAppItem variant='sidebar' />)
  const event = offerInstall()

  expect(event.defaultPrevented).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Install app' }))

  expect(event.prompt).toHaveBeenCalledOnce()
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Install app' })).toBeNull())
})
