import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { useSavedDraft } from './use-saved-draft'

const mocks = vi.hoisted(() => ({ toast: vi.fn(), save: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast }))

interface Settings {
  days: number
  detail: string
}
const draftOf = ({ days, detail }: Settings) => ({ days: String(days), detail })
const settingsOf = ({ days, detail }: ReturnType<typeof draftOf>) => ({ days: Number(days), detail })

const renderDraft = (initial: Settings, loading = false) =>
  renderHook(
    ({ saved }) =>
      useSavedDraft({
        saved,
        toDraft: draftOf,
        save: draft => mocks.save(settingsOf(draft)) as Promise<Settings>,
        failed: 'Could not save',
        loading
      }),
    { initialProps: { saved: initial } }
  )

beforeEach(() => {
  mocks.save.mockImplementation((settings: Settings) => Promise.resolve(settings))
})

it('counts, saves and confirms the edits', async () => {
  const { result } = renderDraft({ days: 7, detail: 'full' })
  expect(result.current.bar.changeCount).toBe(0)

  act(() => result.current.change({ days: '30' }))
  expect(result.current.bar.changeCount).toBe(1)

  await act(async () => {
    await result.current.save()
  })
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith({ days: 30, detail: 'full' })
  expect(result.current.saved).toEqual({ days: 30, detail: 'full' })
  expect(result.current.bar).toMatchObject({ changeCount: 0, saved: true, saving: false })

  act(() => result.current.change({ days: '31' }))
  expect(result.current.bar.saved).toBe(false)
})

it('keeps the edits and says so when saving fails', async () => {
  mocks.save.mockRejectedValue(new Error('Offline'))
  const { result } = renderDraft({ days: 7, detail: 'full' })
  act(() => result.current.change({ days: '30' }))
  await act(async () => {
    await result.current.save()
  })
  expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Could not save', variant: 'danger' }))
  expect(result.current.draft.days).toBe('30')
  expect(result.current.bar).toMatchObject({ changeCount: 1, saved: false })
})

it('follows a change from elsewhere and keeps the edited fields', () => {
  const { result, rerender } = renderDraft({ days: 7, detail: 'full' })
  act(() => result.current.change({ days: '30' }))
  rerender({ saved: { days: 14, detail: 'short' } })
  expect(result.current.draft).toEqual({ days: '30', detail: 'short' })
  act(() => result.current.discard())
  expect(result.current.draft).toEqual({ days: '14', detail: 'short' })
})

it('does not go back to the old values when the page renders again with them after saving', async () => {
  const { result, rerender } = renderDraft({ days: 7, detail: 'full' })
  act(() => result.current.change({ days: '30' }))
  await act(async () => {
    await result.current.save()
  })
  rerender({ saved: { days: 7, detail: 'full' } })
  expect(result.current.draft.days).toBe('30')
})

it('takes what another action saved and drops the edits', async () => {
  const { result } = renderDraft({ days: 7, detail: 'full' })
  act(() => result.current.change({ detail: 'short' }))
  await act(async () => {
    await result.current.replace(() => Promise.resolve({ days: 1, detail: 'full' }), { failed: 'Could not restore' })
  })
  expect(result.current.draft).toEqual({ days: '1', detail: 'full' })
  expect(result.current.bar).toMatchObject({ changeCount: 0, saved: false })
})

it('counts nothing while the values are placeholders', () => {
  const { result } = renderDraft({ days: 7, detail: 'full' }, true)
  act(() => result.current.change({ days: '30' }))
  expect(result.current.bar.changeCount).toBe(0)
  expect(result.current.disabled).toBe(true)
  expect(result.current.fieldChanges.baseline).toBeUndefined()
})

it('hands a failure without a title to the form, until the next edit', async () => {
  mocks.save.mockRejectedValue(new Error('Offline'))
  const { result } = renderHook(() =>
    useSavedDraft({
      saved: { days: 7, detail: 'full' },
      toDraft: draftOf,
      save: draft => mocks.save(settingsOf(draft)) as Promise<Settings>
    })
  )
  act(() => result.current.change({ days: '30' }))
  await act(async () => {
    await result.current.save()
  })
  expect(mocks.toast).not.toHaveBeenCalled()
  expect(result.current.failure?.message).toBeTruthy()
  act(() => result.current.change({ days: '31' }))
  expect(result.current.failure).toBeNull()
})

it('lets the form handle a failure itself', async () => {
  const refused = new Error('Refused')
  const failed = vi.fn()
  mocks.save.mockRejectedValue(refused)
  const { result } = renderHook(() =>
    useSavedDraft({
      saved: { days: 7, detail: 'full' },
      toDraft: draftOf,
      save: draft => mocks.save(settingsOf(draft)) as Promise<Settings>,
      failed
    })
  )
  act(() => result.current.change({ days: '30' }))
  await act(async () => {
    await result.current.save()
  })
  expect(failed).toHaveBeenCalledExactlyOnceWith(refused)
  expect(mocks.toast).not.toHaveBeenCalled()
  expect(result.current.draft.days).toBe('30')
})
