import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ContainerTerminalContent, ContainerTerminalSection } from './container-terminal-section'

const connect = vi.fn()
beforeEach(() => connect.mockReset())

vi.mock('./use-container-terminal', () => ({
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
        android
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

describe('ContainerTerminalSection', () => {
  const web = {
    id: 'web-id',
    shortId: 'web',
    names: ['web'],
    image: 'nginx',
    imageId: 'image',
    command: '',
    createdAt: '2026-01-01',
    state: 'running',
    status: 'Up',
    labels: {},
    managed: false,
    orphaned: false,
    applicationId: null,
    component: null,
    networks: [],
    ports: []
  }
  const access = { ownService: false, hostAccess: null }
  const section = (subject: Partial<Parameters<typeof ContainerTerminalSection>[0]> = {}) =>
    render(
      <ContainerTerminalSection
        container={web}
        access={access}
        startedAt='2026-12-10T13:00:00Z'
        {...subject}
      />
    )

  it('opens a shell in an ordinary container as the user it runs as', () => {
    section()
    expect(screen.queryByText('Quick commands')).toBeNull()
    expect(screen.queryByText('A shell here can reach the host')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(connect).toHaveBeenCalledWith('')
  })

  it('warns when the container can reach its host', () => {
    section({ access: { ownService: false, hostAccess: 'engine-socket' } })
    expect(screen.getByText('A shell here can reach the host')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled()
  })

  it.each([
    ['one of Rebroid’s own services', { access: { ownService: true, hostAccess: null } }],
    ['cannot tell which containers are its own', { access: null }],
    [
      'Open a container workspace from its own page',
      { container: { ...web, managed: true, labels: { 'com.rebroid.kind': 'container-workspace' } } }
    ],
    ['must be running', { container: { ...web, state: 'exited' } }]
  ])('has no terminal when it is refused: %s', (reason, subject) => {
    section(subject)
    expect(screen.getByText(new RegExp(reason))).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
  })
})
