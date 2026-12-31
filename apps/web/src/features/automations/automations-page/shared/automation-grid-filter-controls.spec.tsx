import { fireEvent, render, renderHook, screen } from '@testing-library/react'
import { useTranslations } from 'next-intl'
import { expect, it, vi } from 'vitest'
import { AutomationGridFilterControls, automationGridFilterSummary } from './automation-grid-filter-controls'

it('tells a container from a device and a virtual machine with the same id', async () => {
  const onUpdateGrid = vi.fn()
  const machines = [
    { kind: 'managed', id: 'db', name: 'Phone' },
    { kind: 'virtual-machine', hostId: 'lab', id: 'db', name: 'Server', icon: null },
    { kind: 'container', id: 'db', containerId: 'c1', name: 'db' }
  ] as const
  render(
    <AutomationGridFilterControls
      machines={[...machines]}
      tags={[]}
      gridQuery={{ targetDeviceId: 'db', targetHostId: 'lab' }}
      onUpdateGrid={onUpdateGrid}
    />
  )
  const field = screen.getByRole('combobox', { name: 'Target machine' })
  expect(field).toHaveValue('Server')
  fireEvent.click(field)
  fireEvent.click(await screen.findByRole('option', { name: /^db.*Docker container/ }))
  const filter = { targetDeviceId: 'db', targetHostId: 'container-engine' }
  expect(onUpdateGrid).toHaveBeenCalledExactlyOnceWith({ ...filter, page: 1 })
  const t = renderHook(() => useTranslations('automationWorkflows.filters')).result.current
  const named = automationGridFilterSummary(t, { machines: [...machines], gridQuery: filter, onUpdateGrid })
  expect(named.map(({ value }) => value)).toEqual(['db'])
})
