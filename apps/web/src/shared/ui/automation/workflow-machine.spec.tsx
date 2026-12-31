import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { workflowMachineLookup } from '@/shared/model/workflows/workflow-machine'
import { RunMachineLink } from './workflow-machine'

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
