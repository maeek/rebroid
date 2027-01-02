import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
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

it('says where a task runs once there is more than one place', () => {
  const own = <ScheduledTaskPlaceNote runsOn='own' />
  expect(note({ local: 'blue' }, null, own)).toBeEmptyDOMElement()

  const agents = { local: 'blue', attic: 'teal' }
  expect(note(agents, null, own)).toHaveTextContent('Runs only on This machine.')
  expect(note(agents, 'cellar', own)).toHaveTextContent('Runs only on cellar.')
  note(agents, null, <ScheduledTaskPlaceNote runsOn='docker-hosts' />)
  expect(screen.getByText('Runs on this machine and on every agent with Docker.')).toBeVisible()
})
