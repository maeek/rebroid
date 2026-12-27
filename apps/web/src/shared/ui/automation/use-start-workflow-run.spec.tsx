import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { withIntl } from '@/test/intl-provider'
import { useStartWorkflowRun } from './use-start-workflow-run'
import type { AutomationRun } from '@/shared/contracts/automation'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const started = vi.fn()
const staleInputs = vi.fn()
const options = { started, staleInputs, fallback: 'Bez odpowiedzi' }
const polish = () => renderHook(() => useStartWorkflowRun(), { wrapper: withIntl('pl') }).result

beforeEach(() => vi.clearAllMocks())

it('hands over the run it started, and starts one at a time', async () => {
  const run = { id: 'run-1' } as AutomationRun
  const request = vi.fn(async () => actionOk(run))
  const result = polish()
  await act(async () => {
    const { start } = result.current
    await Promise.all([start(request, options), start(request, options)])
  })
  expect(request).toHaveBeenCalledOnce()
  expect(started).toHaveBeenCalledExactlyOnceWith(run)
  expect(staleInputs).not.toHaveBeenCalled()
  expect(result.current).toMatchObject({ pending: false, failure: null })
})

it('says in the active language that the inputs changed, in a toast or on the page', async () => {
  const request = async () => actionOk({ staleInputs: true } as const)
  const message = expect.stringMatching(/^Dane wejściowe przepływu pracy uległy zmianie/)
  const result = polish()
  await act(() => result.current.start(request, options))
  expect(result.current.failure).toMatchObject({ message })
  expect(toast).not.toHaveBeenCalled()

  await act(() => result.current.start(request, { ...options, failed: 'Nie udało się' }))
  expect(result.current.failure).toBeNull()
  expect(toast).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ title: 'Nie udało się', description: message, variant: 'danger' })
  )
  expect(staleInputs).toHaveBeenCalledTimes(2)
  expect(started).not.toHaveBeenCalled()
})

it('names the kind of refusal in the active language and keeps what was entered', async () => {
  const result = polish()
  await act(() =>
    result.current.start(async () => actionError({ message: 'The device is busy.', code: 'conflict' }), options)
  )
  expect(result.current.failure?.message).toMatch(/^Element zmienił się lub jest w użyciu\..*The device is busy\./)
  expect(staleInputs).not.toHaveBeenCalled()
})
