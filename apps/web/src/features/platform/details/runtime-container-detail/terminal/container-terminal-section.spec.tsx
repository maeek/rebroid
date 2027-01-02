import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ContainerTerminalSection } from './container-terminal-section'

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

const agentId = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10'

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
        hostId='local'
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

  it('opens one on the host of an agent, which knows no more about it', () => {
    section({ hostId: agentId, access: null })
    expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled()
  })

  it.each([
    ['one of Rebroid’s own services', { access: { ownService: true, hostAccess: null } }],
    ['cannot tell whether this container is its own', { access: null }],
    [
      'Open a container workspace from its own page',
      { container: { ...web, managed: true, labels: { 'com.rebroid.kind': 'container-workspace' } } }
    ],
    ['must be running', { container: { ...web, state: 'exited' } }],
    ['Rebroid manages this container', { hostId: agentId, access: null, container: { ...web, managed: true } }]
  ])('has no terminal when it is refused: %s', (reason, subject) => {
    section(subject)
    expect(screen.getByText(new RegExp(reason))).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
  })
})
