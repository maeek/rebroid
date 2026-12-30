import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { saveBlob } from '@/lib/save-url'
import { machineSummary } from '@/test/orchestrator-fixtures'
import { useExportMachineDefinition } from './export-machine-definition'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), toastFailure: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/lib/save-url', () => ({ saveBlob: vi.fn() }))

it('saves the domain XML under the name on the host', async () => {
  vi.mocked(getBff).mockResolvedValue({ xml: '<domain/>' })
  const machine = machineSummary({ name: 'web-01', displayName: 'Web server' })
  await renderHook(() => useExportMachineDefinition()).result.current(machine)

  expect(getBff).toHaveBeenCalledExactlyOnceWith(
    `/api/bff/virtual-machines/machines/${machine.hostId}/${machine.uuid}/xml`
  )
  expect(saveBlob).toHaveBeenCalledExactlyOnceWith(expect.any(Blob), 'web-01.xml')
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Definition exported', variant: 'success' }))
})

it('saves nothing when the XML cannot be read', async () => {
  vi.mocked(getBff).mockRejectedValue(new Error('gone'))
  await renderHook(() => useExportMachineDefinition()).result.current(machineSummary())
  expect(saveBlob).not.toHaveBeenCalled()
  expect(toast).not.toHaveBeenCalled()
})
