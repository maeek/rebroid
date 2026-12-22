import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { runMachine, workflowMachineLookup } from '@/shared/model/workflows/workflow-machine'
import { RunMachineLink, workflowMachineHref } from './workflow-machine'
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
