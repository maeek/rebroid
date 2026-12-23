import { fireEvent, render, renderHook, screen } from '@testing-library/react'
import { useTranslations } from 'next-intl'
import { expect, it, vi } from 'vitest'
import { AutomationGridFilterControls, automationGridFilterSummary } from './automation-grid-filter-controls'

it('keeps a tag named all distinct from clearing the tag filter', async () => {
  const onUpdateGrid = vi.fn()
  const props = { machines: [], tags: ['all'], onUpdateGrid }
  const { rerender } = render(
    <AutomationGridFilterControls
      {...props}
      gridQuery={{}}
    />
  )
  const field = screen.getByRole('combobox', { name: 'Tag' })
  expect(field).toHaveTextContent('All tags')
  fireEvent.click(field)
  const tag = await screen.findByRole('option', { name: 'all' })
  fireEvent.pointerDown(tag, { pointerType: 'mouse' })
  fireEvent.click(tag)
  expect(onUpdateGrid).toHaveBeenCalledWith({ tag: 'all', page: 1 })
  rerender(
    <AutomationGridFilterControls
      {...props}
      gridQuery={{ tag: 'all' }}
    />
  )
  fireEvent.click(field)
  const clear = await screen.findByRole('option', { name: 'All tags' })
  fireEvent.pointerDown(clear, { pointerType: 'mouse' })
  fireEvent.click(clear)
  expect(onUpdateGrid).toHaveBeenLastCalledWith({ tag: undefined, page: 1 })
  const t = renderHook(() => useTranslations('automationWorkflows.filters')).result.current
  expect(automationGridFilterSummary(t, { ...props, gridQuery: { lastRun: 'all' } })).toEqual([])
})

it.each([
  [{ targetDeviceId: 'gone', targetHostId: 'lab' }, 'gonelab'],
  [{ targetDeviceId: 'gone', targetHostId: 'container-engine' }, 'goneDocker container'],
  [{ targetDeviceId: 'gone' }, 'gone']
])('shows the id of a filtered machine that it cannot name, and keeps the filter', async (gridQuery, text) => {
  const onUpdateGrid = vi.fn()
  render(
    <AutomationGridFilterControls
      machines={[]}
      tags={[]}
      gridQuery={gridQuery}
      onUpdateGrid={onUpdateGrid}
    />
  )
  const field = screen.getByRole('combobox', { name: 'Target machine' })
  expect(field).toHaveValue('gone')
  fireEvent.click(field)
  const option = await screen.findByRole('option', { selected: true })
  expect(option).toHaveTextContent(text)
  fireEvent.pointerDown(option, { pointerType: 'mouse' })
  fireEvent.click(option)
  for (const [patch] of onUpdateGrid.mock.calls) expect(patch).toMatchObject(gridQuery)
})

it('names the filtered machine by its host and its UUID', () => {
  const onUpdateGrid = vi.fn()
  const t = renderHook(() => useTranslations('automationWorkflows.filters')).result.current
  const machine = { kind: 'virtual-machine' as const, hostId: 'lab', id: 'uuid', name: 'Build server', icon: null }
  const target = (targetHostId?: string) =>
    automationGridFilterSummary(t, {
      machines: [machine],
      gridQuery: { targetDeviceId: 'uuid', targetHostId },
      onUpdateGrid
    })[0]
  expect(target('lab').value).toBe('Build server')
  expect(target('attic').value).toBe('uuid')
  expect(target().value).toBe('uuid')
  target('lab').onRemove()
  expect(onUpdateGrid).toHaveBeenCalledWith({ targetDeviceId: undefined, targetHostId: undefined, page: 1 })
})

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
