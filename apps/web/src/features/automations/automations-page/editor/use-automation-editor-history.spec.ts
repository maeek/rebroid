import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { defaultForm } from './builder-utils'
import { useAutomationEditorHistory } from './use-automation-editor-history'

describe('workflow editor history', () => {
  it('can redo a secret-only edit before saving and forgets the value after saving', () => {
    const { result } = renderHook(() => useAutomationEditorHistory(defaultForm()))
    const inputs = [{ key: 'token', type: 'secret' }] as const
    act(() => result.current.editInputs([...inputs]))
    act(() => result.current.editInputs([...inputs], { key: 'token', value: 'draft-only' }))
    act(() =>
      result.current.commitEditorChange(snapshot => {
        expect(JSON.stringify(snapshot)).not.toContain('draft-only')
        return snapshot
      })
    )
    act(() => result.current.undo())
    expect(result.current.secretChanges).toEqual({})
    act(() => result.current.redo())
    expect(result.current.secretChanges).toEqual({ token: 'draft-only' })
    act(() =>
      result.current.commitEditorChange(snapshot => ({ ...snapshot, form: { ...snapshot.form, name: 'Changed' } }))
    )
    act(() => result.current.markEditorSaved({ form: result.current.form, yamlOpen: false, yamlDraft: '' }))
    expect(result.current.secretChanges).toEqual({})
    act(() => result.current.undo())
    expect(result.current.secretChanges).toEqual({})
    act(() => result.current.undo())
    expect(result.current.form.inputs).toEqual([{ key: 'machine', type: 'android', required: true }])
  })
})
