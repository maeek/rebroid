// @vitest-environment jsdom

import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { useMachineCreatedToast } from './use-machine-created-toast'
import type { VirtualMachineCreateResponse } from '@/shared/contracts/virtual-machines'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const created = (incomplete: VirtualMachineCreateResponse['incomplete']) =>
  ({ host: {}, machine: { name: 'build', displayName: 'Build box' }, incomplete }) as VirtualMachineCreateResponse

const report = (response: VirtualMachineCreateResponse, starting: boolean) => {
  const { result } = renderHook(() => useMachineCreatedToast())
  result.current(response, starting)
}

afterEach(() => vi.clearAllMocks())

describe('created machine toast', () => {
  it.each([
    [true, 'Build box was created and is starting.'],
    [false, 'Build box was created.']
  ])('reports a complete create (starting: %s)', (starting, title) => {
    report(created([]), starting)
    expect(toast).toHaveBeenCalledWith({ title, description: undefined, variant: 'success' })
  })

  it('warns when autostart could not be turned on', () => {
    report(created(['autostart']), true)
    expect(toast).toHaveBeenCalledWith({
      title: 'Build box was created and is starting.',
      description: 'Autostart could not be turned on.',
      variant: 'warning'
    })
  })
})
