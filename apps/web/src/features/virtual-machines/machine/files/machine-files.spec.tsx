import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { plainConnectionAccess } from '@/shared/testing/connection-access'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { MachineFilesSection } from './machine-files-section'
import { useMachineFiles } from './use-machine-files'
import type { VirtualMachineConsoleInfo } from '@/shared/contracts/virtual-machines'
import type { RemoteFiles } from '@/shared/ui/remote-screen/remote-files'
import type { MachineConnection } from '@rebroid/core/virtual-machines/connections'
import type { MachineRdpInfo } from '@rebroid/core/virtual-machines/console'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
// It has a spec of its own.
vi.mock('@/shared/ui/remote-screen/remote-files', async () => {
  const { createPortal } = await import('react-dom')
  return {
    RemoteFiles: ({ name, place, connectAtOnce, chooseSignIn, options }: React.ComponentProps<typeof RemoteFiles>) => (
      <>
        <p data-testid='session'>{`${name} ${connectAtOnce ? 'at once' : 'on a click'} ${chooseSignIn ? 'saves' : 'asks'} ${options?.command || 'shell'}`}</p>
        {place ? createPortal(<p>{`Files of ${name}`}</p>, place) : null}
      </>
    )
  }
})

const hostId = 'lab-1'
const access = { use: true, manage: true, typeAddress: true }
const consoleInfo = { automation: { automation: 'idle', viewerInput: 'allow' } } as VirtualMachineConsoleInfo
const connection = (id: string, name: string, part: Partial<MachineConnection> = {}): MachineConnection => ({
  id,
  name,
  protocol: 'ssh',
  host: null,
  port: 22,
  ...plainConnectionAccess,
  identity: { pinned: null, offered: null },
  createdAt: '2026-12-25T10:00:00.000Z',
  ...part
})

let links: MachineConnection[]
let rdpState: MachineRdpInfo['state']
let machines = 0
let uuid = ''

type Options = { shown?: boolean; mine?: boolean; running?: boolean; connections?: typeof access | null }

const Machine = ({ shown = true, mine = true, running = true, connections = access }: Options) => {
  const { session, ...files } = useMachineFiles({
    machine: { hostId, uuid, state: running ? 'running' : 'shutoff' },
    console: consoleInfo,
    shown,
    connections: connections ?? undefined,
    mayConnect: true,
    mine
  })
  return (
    <>
      {shown ? (
        <MachineFilesSection
          hostId={hostId}
          uuid={uuid}
          hostKind='agent'
          files={files}
          connections={connections ?? undefined}
          onConnect={files.showRemoteDesktop ?? undefined}
        />
      ) : null}
      {session}
    </>
  )
}
const show = (options: Options = {}) => render(<Machine {...options} />, { wrapper: QueryClientWrapper })

beforeEach(() => {
  machines += 1
  uuid = `6f2c5d1a-3b8e-4c47-9a10-${String(machines).padStart(12, '0')}`
  links = []
  rdpState = 'available'
  window.localStorage.clear()
  vi.mocked(getBff)
    .mockReset()
    .mockImplementation(async url =>
      url.endsWith('/console/rdp')
        ? { state: rdpState }
        : { connections: links, typedAddresses: true, foundAddresses: 'available' }
    )
})

describe('the files of a virtual machine', () => {
  it('opens the files of the SSH connection, with its saved sign-in at once', async () => {
    links = [connection('one', 'Shell', { signInId: 'saved' }), connection('two', 'Screen', { protocol: 'vnc' })]
    show()
    expect(await screen.findByText('Files of Shell')).toBeInTheDocument()
    expect(screen.getByTestId('session')).toHaveTextContent('Shell at once saves shell')
  })

  it('offers to add an SSH connection', async () => {
    show()
    expect(await screen.findByText('No SSH connection')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Add SSH connection' }))
    expect(await screen.findByRole('dialog', { name: 'Add a connection' })).toBeInTheDocument()
  })
})
