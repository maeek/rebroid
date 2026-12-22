import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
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
