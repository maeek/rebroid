import type { ReactNode } from 'react'
import { render } from '@testing-library/react'
import { expect, it } from 'vitest'
import { HostColorsProvider } from '@/shared/model/hosts/host-colors-context'
import { ScheduledTaskPlaceNote } from './scheduled-task-place'

const note = (colors: Record<string, string>, localName: string | null, node: ReactNode) =>
  render(
    <HostColorsProvider
      colors={colors}
      localName={localName}
    >
      {node}
    </HostColorsProvider>
  ).container

const attic = { id: 'attic', name: 'attic' }
const hosts = [{ id: 'local', name: 'This machine' }, attic]

it('says where a task runs once there is more than one place', () => {
  const own = (
    <ScheduledTaskPlaceNote
      action={{ runsOn: 'own' }}
      payload={null}
      hosts={hosts}
    />
  )
  const docker = (chosen?: 'all' | string[]) => (
    <ScheduledTaskPlaceNote
      action={{ runsOn: 'docker-hosts', defaultHosts: 'own' }}
      payload={chosen ? { hosts: chosen } : null}
      hosts={hosts}
    />
  )
  expect(note({ local: 'blue' }, null, own)).toBeEmptyDOMElement()

  const agents = { local: 'blue', attic: 'teal' }
  expect(note(agents, null, own)).toHaveTextContent('Runs only on This machine.')
  expect(note(agents, 'cellar', own)).toHaveTextContent('Runs only on cellar.')
  expect(note(agents, null, docker())).toHaveTextContent('Runs only on This machine.')
  expect(note(agents, null, docker(['local', 'attic']))).toHaveTextContent('Runs on This machine and attic.')
  expect(note(agents, null, docker('all'))).toHaveTextContent(
    'Runs on this machine and on every connected agent with Docker.'
  )
  expect(note(agents, null, docker(['removed']))).toHaveTextContent('no longer there')
})
