// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

beforeEach(() => vi.clearAllMocks())

describe('a tuning value the host cannot take', () => {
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
