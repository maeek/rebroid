import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { withBusyMachines } from '@/shared/testing/busy-machines-wrapper'
import { MachineCaption } from './machine-caption'
import { MachineRunMark } from './machine-run-mark'
import { RunAwareDescription } from './machine-run-warning'
import type { BusyMachine } from '@/shared/contracts/busy-machine'
import type { Route } from 'next'

vi.mock('@/lib/http/bff', () => ({ getBff: () => new Promise(() => undefined) }))

const phone = { kind: 'managed', id: 'phone' } as const
const desk = { kind: 'virtual-machine', hostId: 'lab', id: 'desk' } as const
const own: BusyMachine = {
  targetKind: 'managed',
  targetDeviceId: 'phone',
  run: { driver: 'workflow', workflowName: 'Nightly', href: '/automations/runs/1' as Route }
}
const foreign: BusyMachine = { targetKind: 'virtual-machine', targetDeviceId: 'desk', targetHostId: 'lab', run: null }

it('leads to the run of a workflow, and only where it may be a link', () => {
  const { rerender } = render(
    <MachineRunMark
      machine={phone}
      linked
    />,
    { wrapper: withBusyMachines([own]) }
  )
  const link = screen.getByRole('link', { name: 'Workflow running' })
  expect(link).toHaveAttribute('href', '/automations/runs/1')
  expect(link).toHaveAttribute('title', 'Workflow “Nightly” is running')
  rerender(<MachineRunMark machine={phone} />)
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.getByText('Workflow running')).toBeInTheDocument()
})

it('says no more than that of a run of another account', () => {
  render(
    <MachineRunMark
      machine={desk}
      linked
    />,
    { wrapper: withBusyMachines([own, foreign]) }
  )
  expect(screen.getByText('Automation running')).toBeInTheDocument()
  expect(screen.queryByRole('link')).toBeNull()
})

it('is absent from a machine without a run, and from the same id on another host', () => {
  render(
    <>
      <MachineRunMark machine={{ ...desk, hostId: 'other' }} />
      <MachineRunMark machine={null} />
      <MachineCaption
        machine={{ kind: 'external', id: 'phone' }}
        detail='Phone'
      />
    </>,
    { wrapper: withBusyMachines([own, foreign]) }
  )
  expect(screen.queryByText(/running/)).toBeNull()
  expect(screen.getByText('Phone')).toBeInTheDocument()
})

it('warns before a change only while a run would be disturbed', () => {
  const wrapper = withBusyMachines([own, foreign])
  const { rerender } = render(<RunAwareDescription machines={[phone]}>It stops.</RunAwareDescription>, { wrapper })
  expect(screen.getByText(/It stops/)).toBeInTheDocument()
  expect(screen.getByText('The workflow “Nightly” is running here. This can make it fail.')).toBeInTheDocument()
  rerender(<RunAwareDescription machines={[phone, desk]}>They stop.</RunAwareDescription>)
  expect(screen.getByText('Automations are running on 2 of them. This can make them fail.')).toBeInTheDocument()
  rerender(<RunAwareDescription machines={[{ kind: 'managed', id: 'idle' }]}>It stops.</RunAwareDescription>)
  expect(screen.queryByText(/fail/)).toBeNull()
})
