import type { ReactNode } from 'react'
import {
  NewRemoteDesktopLoading,
  NewRemoteDesktopPage
} from '@/features/remote-desktops/create/new-remote-desktop-page'
import { RemoteDesktopLoading } from '@/features/remote-desktops/desktop/remote-desktop-loading'
import { RemoteDesktopPage } from '@/features/remote-desktops/desktop/remote-desktop-page'
import { previewRemoteDesktop } from '@/features/remote-desktops/preview-data'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import type { ConnectableMachine } from '@/shared/contracts/virtual-machines'

const everything = remoteDesktopAbilities({}, true)

/** Office PC over SSH, whose sign-in a test can answer without a protocol of its own. */
const office = {
  ...previewRemoteDesktop,
  protocol: 'ssh',
  port: 22,
  identity: { pinned: null, offered: null },
  lastOpenedAt: null
} as const

/** The longest texts a page has to hold. */
const long = {
  ...previewRemoteDesktop,
  name: 'Accounting workstation in the reading room of the second floor',
  host: 'workstation-accounting-second-floor.reading-room.departments.office.example.com',
  port: 33389
} as const

const ownMachines: ConnectableMachine[] = [
  { hostId: 'lab', hostName: 'Lab', uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01', name: 'Build server' },
  {
    hostId: 'rack',
    hostName: 'The rack in the basement of the second building',
    uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c02',
    name: 'Windows 11 for the tests of the accounting department'
  }
]

export const remoteDesktopPreviews = {
  'remote-desktop-new': () => (
    <NewRemoteDesktopPage
      protocol='ssh'
      available={{ value: true }}
      ownMachines={{ value: [] }}
    />
  ),
  'remote-desktop-new-own-machines': () => (
    <NewRemoteDesktopPage
      protocol='ssh'
      available={{ value: true }}
      ownMachines={{ value: ownMachines }}
    />
  ),
  'remote-desktop-new-loading': () => <NewRemoteDesktopLoading protocol='ssh' />,
  'remote-desktop': () => (
    <RemoteDesktopPage
      initial={office}
      abilities={everything}
    />
  ),
  'remote-desktop-long': () => (
    <RemoteDesktopPage
      initial={long}
      abilities={everything}
      owner={{ name: 'Alexandra Kowalska-Wiśniewska' }}
    />
  ),
  'remote-desktop-relay-missing': () => (
    <RemoteDesktopPage
      initial={{ ...office, connectsFrom: { ...office.connectsFrom, state: 'off' } }}
      abilities={everything}
    />
  ),
  'remote-desktop-agent-away': () => (
    <RemoteDesktopPage
      initial={{ ...office, connectsFrom: { hostId: 'lab', name: 'Lab', state: 'away' } }}
      abilities={everything}
    />
  ),
  'remote-desktop-loading': () => <RemoteDesktopLoading />
} satisfies Record<string, () => ReactNode>

export const isRemoteDesktopPreview = (editor: string | undefined): editor is keyof typeof remoteDesktopPreviews =>
  editor !== undefined && Object.hasOwn(remoteDesktopPreviews, editor)
