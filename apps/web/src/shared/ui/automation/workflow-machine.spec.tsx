import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { machinesByTarget, runMachine, workflowMachineLookup } from '@/shared/model/workflows/workflow-machine'
import { RunMachineLink, TargetMachineLink, workflowMachineHref } from './workflow-machine'
import type { WorkflowMachine } from '@/shared/contracts/automation'

it.each([
  [{ targetKind: 'managed' as const }, '/machines/android/one', '/machines/android/one/workflows?run=run'],
  [{ targetKind: 'external' as const }, '/machines/external/one', '/machines/external/one'],
  [{ targetKind: 'virtual-machine' as const, targetHostId: 'lab' }, '/machines/vm/lab/one', '/machines/vm/lab/one']
])('links the machine of a run by its kind', (kind, href, runHref) => {
  const run = { ...kind, targetDeviceId: 'one' }
  const machine = runMachine(run)
  const { byKey } = workflowMachineLookup([{ ...machine, name: 'Lab machine', icon: null } as WorkflowMachine])
  const { rerender } = render(
    <RunMachineLink
      run={run}
      machines={byKey}
    />
  )
  expect(screen.getByRole('link', { name: 'Lab machine' })).toHaveAttribute('href', href)
  expect(workflowMachineHref(machine, 'run')).toBe(runHref)
  rerender(
    <RunMachineLink
      run={run}
      machines={new Map()}
    />
  )
  expect(screen.getByRole('link', { name: 'one' })).toHaveAttribute('href', href)
})

it('links the machine of a schedule, and only names one that is not among the machines', () => {
  const target = { kind: 'virtual-machine', hostId: 'lab', uuid: 'one' } as const
  const machine = { kind: 'virtual-machine', hostId: 'lab', id: 'one', name: 'Build server', icon: null } as const
  const { rerender } = render(
    <TargetMachineLink
      target={target}
      machines={machinesByTarget([machine])}
    />
  )
  expect(screen.getByRole('link', { name: 'Build server' })).toHaveAttribute('href', '/machines/vm/lab/one')
  for (const gone of [
    { ...target, hostId: 'attic' },
    { kind: 'device', id: 'one' },
    { kind: 'container', name: 'one' }
  ] as const) {
    rerender(
      <TargetMachineLink
        target={gone}
        machines={machinesByTarget([machine])}
      />
    )
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('one')).toHaveAttribute('title', 'one')
  }
})

it('links the container of a run only while it is listed, not one that replaced it under its name', () => {
  const run = { targetKind: 'container', targetDeviceId: 'db', targetContainerId: 'c1' } as const
  const page = (containerId?: string) => (
    <RunMachineLink
      run={run}
      machines={
        workflowMachineLookup(containerId ? [{ kind: 'container', id: 'db', containerId, name: 'db' }] : []).byKey
      }
      fallback='Open machine'
    />
  )
  const { rerender } = render(page('c1'))
  expect(screen.getByRole('link', { name: 'db' })).toHaveAttribute('href', '/admin/docker/containers/local/c1')
  for (const other of ['c2', undefined]) {
    rerender(page(other))
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('db')).toBeVisible()
  }
})
