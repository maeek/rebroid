import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ContainerTerminalContent } from './container-terminal-section'

const connect = vi.fn()

vi.mock('./use-container-terminal', () => ({
  terminalFontSizes: { min: 10, max: 20, initial: 14 },
  useContainerTerminal: () => ({
    host: { current: null },
    status: 'idle',
    message: '',
    connectedAt: null,
    hasScreen: false,
    fontSize: 14,
    connect,
    disconnect: vi.fn(),
    setFontSize: vi.fn(),
    insert: vi.fn(),
    clear: vi.fn(),
    selection: () => ''
  })
}))

describe('ContainerTerminalContent', () => {
  it('connects as a picked Android user by numeric ID', async () => {
    render(
      <ContainerTerminalContent
        containerId='container-id'
        containerName='runtime'
        startedAt='2026-12-10T13:00:00Z'
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent('Not connected')
    expect(screen.getByText('/system/bin/sh')).toBeVisible()
    expect(screen.getByRole('button', { name: 'getprop ro.build.version.release' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Run as root. Change user' }))
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /shell/ }))
    expect(await screen.findByRole('button', { name: 'Run as shell. Change user' })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(connect).toHaveBeenCalledWith('2000')
  })
})
