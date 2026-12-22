// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { updateVirtualMachineTuningAction } from '@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions'
import { actionError } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { InterfaceBandwidth, MemoryTuning, ProcessorTuning } from './tuning-sections'
import { useTuningDraft } from './use-tuning-draft'

const mac = '52:54:00:00:00:01'
const saved = vi.hoisted(() => {
  const pair = <T,>(value: T) => ({ live: value, config: value })
  return {
    running: true,
    persistent: true,
    host: {
      cpuCount: 2,
      onlineCpus: [0, 1],
      numaCells: [
        { cell: 0, freeBytes: 1 },
        { cell: 1, freeBytes: 1 }
      ],
      hugePages: null
    },
    vcpus: pair({ current: 1, maximum: 1 }),
    vcpuPins: pair([]),
    vcpuPlacement: [],
    emulatorPin: pair([]),
    iothreads: pair([]),
    scheduler: { type: 'posix', parameters: pair({ cpuShares: 1024 }) },
    memoryLimits: pair({}),
    balloon: pair(null),
    memoryStatsPeriod: pair(5),
    numa: pair({ mode: 'strict', nodeset: [1] }),
    interfaces: [
      { mac: '52:54:00:00:00:01', target: 'vnet0', bandwidth: pair({ inbound: { average: 10, peak: 0, burst: 0 } }) }
    ],
    disks: [],
    lifecycle: pair(null)
  }
})

vi.mock('@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions', () => ({
  updateVirtualMachineTuningAction: vi.fn()
}))
vi.mock('./use-machine-tuning', () => ({
  machineTuningQueryKey: () => ['tuning'],
  useMachineTuning: () => ({ data: saved })
}))

const Editor = () => {
  const editor = useTuningDraft('lab-1', 'u', true)
  return (
    <>
      <ProcessorTuning
        editor={editor}
        disabled={false}
      />
      <MemoryTuning
        editor={editor}
        disabled={false}
      />
      <InterfaceBandwidth
        editor={editor}
        mac={mac}
        disabled={false}
      />
      <output>{`${editor.count} changed${editor.invalid ? ', invalid' : ''}`}</output>
      <button onClick={() => void editor.apply()}>Apply</button>
    </>
  )
}

const field = (name: string) => screen.getByRole('spinbutton', { name })
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } })

beforeEach(() => vi.clearAllMocks())

describe('a tuning value the host cannot take', () => {
  it.each([
    ['CPU weight', '1', 'from 2 to 262,144'],
    ['CPU weight', '0', 'from 2 to 262,144'],
    ['CPU weight', '', 'from 2 to 262,144'],
    ['CPU weight', '262145', 'from 2 to 262,144'],
    ['CPU cap per vCPU', '0', 'from 1 to 100'],
    ['CPU cap per vCPU', '150', 'from 1 to 100'],
    ['Hard limit', '0', 'from 1 to 8,796,093,022,207'],
    ['Hard limit', '-1', 'from 1 to 8,796,093,022,207'],
    ['Soft limit', '99999999999999', 'from 1 to 8,796,093,022,207'],
    ['Memory statistics', '-1', 'from 0 to 2,147,483,647'],
    ['Inbound: Average', '0', 'from 1 to 4,294,967,295'],
    ['Inbound: Peak', '-4', 'from 0 to 4,294,967,295'],
    ['Outbound: Average', '4294967296', 'from 1 to 4,294,967,295']
  ])('is refused at its field: %s %j', (name, value, range) => {
    render(<Editor />, { wrapper: QueryClientWrapper })
    type(name, value)
    expect(field(name)).toHaveValue(value === '' ? null : Number(value))
    expect(field(name)).toBeInvalid()
    expect(field(name)).toHaveAccessibleDescription(new RegExp(`Enter a whole number ${range}\\.`))
    expect(screen.getByRole('status')).toHaveTextContent(/^\d changed, invalid$/)
  })

  it('is refused when no NUMA node is left', () => {
    render(<Editor />, { wrapper: QueryClientWrapper })
    fireEvent.click(screen.getByRole('button', { name: /Node 1/ }))
    expect(screen.getByText('Choose at least one node.')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('1 changed, invalid')
    fireEvent.click(screen.getByRole('button', { name: /Node 0/ }))
    expect(screen.queryByText('Choose at least one node.')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('1 changed')
    expect(screen.getByRole('status')).not.toHaveTextContent('invalid')
  })
})

it.each([
  ['CPU weight', '2'],
  ['CPU cap per vCPU', '100'],
  ['Hard limit', '512'],
  ['Memory statistics', '0'],
  ['Inbound: Average', '']
])('takes %s %j', (name, value) => {
  render(<Editor />, { wrapper: QueryClientWrapper })
  type(name, value)
  expect(field(name)).toBeValid()
  expect(screen.getByRole('status')).toHaveTextContent(/^\d changed$/)
})

it.each<Record<string, string[]>>([
  { 'change.memoryStatsPeriod': ['Enter a smaller or shorter value.'] },
  { 'memoryStatsPeriod.seconds': ['value_out_of_range'] }
])('shows a refusal in its section: %j', async fieldErrors => {
  vi.mocked(updateVirtualMachineTuningAction).mockResolvedValue(
    actionError({ code: 'validation', message: 'Refused', fieldErrors })
  )
  render(<Editor />, { wrapper: QueryClientWrapper })
  type('Memory statistics', '7')
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
  expect(await screen.findByText('Part of the change was refused')).toBeInTheDocument()
  expect(screen.getByText('A value is not valid or outside its range.')).toBeInTheDocument()
})
