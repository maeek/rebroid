import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { DisplayFitButton } from './display-fit-button'
import { StreamStatusIndicator } from './surface-chrome'

it.each([
  ['transport-fallback', 'WebSocket', /The stream uses WebSocket/],
  ['profile-shared', 'Shared stream', /Another viewer started this stream/]
] as const)('names the %s status and explains it', async (code, label, description) => {
  render(
    <TooltipProvider delayDuration={0}>
      <StreamStatusIndicator status={{ code, severity: 'info', blocking: false, message: 'From the viewer' }} />
    </TooltipProvider>
  )
  const status = screen.getByRole('status')
  expect(status).toHaveTextContent(label)
  fireEvent.focus(status)
  fireEvent.mouseEnter(status)
  fireEvent.mouseMove(status)
  expect(await screen.findByText(description)).toBeInTheDocument()
})

it('switches between the size of the window and that of the device, except during a workflow', () => {
  const onToggle = vi.fn()
  const button = (enabled: boolean, held = false) => (
    <TooltipProvider>
      <DisplayFitButton fit={{ enabled, held, onToggle }} />
    </TooltipProvider>
  )
  const { rerender } = render(button(false))
  fireEvent.click(screen.getByRole('button', { name: 'Fit to window' }))
  expect(onToggle).toHaveBeenCalledOnce()
  rerender(button(true))
  expect(screen.getByRole('button', { name: 'Use original size' })).toBeEnabled()
  rerender(button(false, true))
  expect(screen.getByRole('button', { name: 'Original size while a workflow runs' })).toBeDisabled()
})
