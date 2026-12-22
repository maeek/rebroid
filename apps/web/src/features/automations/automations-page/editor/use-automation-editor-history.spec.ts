import { StrictMode, createElement } from 'react'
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

  it('keeps the machine in front of the inputs while others are added, edited and removed', () => {
    const machine = { key: 'machine', type: 'virtual-machine', required: true } as const
    const title = { key: 'title', type: 'text' } as const
    const { result } = renderHook(() =>
      useAutomationEditorHistory({ ...defaultForm(), inputs: [{ key: 'old', type: 'text' }, machine] })
    )
    for (const values of [[title], [{ ...title, default: 'beta' }, { key: 'pin', type: 'secret' } as const], []]) {
      act(() => result.current.editInputs(values))
      expect(result.current.form.inputs).toEqual([machine, ...values])
    }
    act(() => result.current.undo())
    expect(result.current.form.inputs[0]).toEqual(machine)
  })

  it('changes only the type of the machine, as one undoable edit', () => {
    const pin = { key: 'pin', type: 'secret' } as const
    const { result } = renderHook(() =>
      useAutomationEditorHistory({ ...defaultForm(), inputs: [{ key: 'host', type: 'android', required: true }, pin] })
    )
    act(() => result.current.changeMachineType('virtual-machine'))
    expect(result.current.form.inputs).toEqual([{ key: 'host', type: 'virtual-machine', required: true }, pin])
    expect(result.current.hasUnsavedChanges).toBe(true)
    act(() => result.current.undo())
    expect(result.current.form.inputs[0]).toMatchObject({ key: 'host', type: 'android' })
    expect(result.current.hasUnsavedChanges).toBe(false)
  })

  it('undoes and redoes a committed change as one entry under Strict Mode', () => {
    const { result } = renderHook(() => useAutomationEditorHistory(defaultForm()), {
      wrapper: ({ children }) => createElement(StrictMode, null, children)
    })
    const first = result.current.form.name

    act(() =>
      result.current.commitEditorChange(snapshot => ({ ...snapshot, form: { ...snapshot.form, name: 'Edited' } }))
    )
    expect(result.current.hasUnsavedChanges).toBe(true)

    act(() => result.current.undo())
    expect(result.current.form.name).toBe(first)
    expect(result.current.canUndo).toBe(false)
    expect(result.current.hasUnsavedChanges).toBe(false)

    act(() => result.current.redo())
    expect(result.current.form.name).toBe('Edited')
    expect(result.current.canRedo).toBe(false)
  })

  it('preserves redo across a no-op and mode switch, and clears it after a new edit', () => {
    const { result } = renderHook(() => useAutomationEditorHistory(defaultForm()))
    const yaml = result.current.visualYaml!

    act(() => {
      result.current.commitEditorChange(snapshot => ({
        ...snapshot,
        form: { ...snapshot.form, description: 'Changed' }
      }))
      result.current.undo()
      result.current.commitEditorChange(snapshot => ({ ...snapshot }))
      result.current.changeEditorView(snapshot => ({ ...snapshot, yamlOpen: true, yamlDraft: yaml }))
    })
    expect(result.current.canRedo).toBe(true)
    expect(result.current.canUndo).toBe(false)
    expect(result.current.hasUnsavedChanges).toBe(false)

    act(() => result.current.commitEditorChange(snapshot => ({ ...snapshot, yamlDraft: '# Draft\n' + yaml })))
    expect(result.current.canRedo).toBe(false)
    expect(result.current.hasUnsavedChanges).toBe(true)
  })

  it('uses the last successful save as the baseline independently of undo availability', () => {
    const { result } = renderHook(() => useAutomationEditorHistory(defaultForm()))
    const changeName = (name: string) =>
      result.current.commitEditorChange(snapshot => ({ ...snapshot, form: { ...snapshot.form, name } }))

    act(() => changeName('Saved'))
    act(() => result.current.markEditorSaved({ form: result.current.form, yamlOpen: false, yamlDraft: '' }))
    expect(result.current.canUndo).toBe(true)
    expect(result.current.hasUnsavedChanges).toBe(false)

    act(() => result.current.undo())
    expect(result.current.hasUnsavedChanges).toBe(true)
    act(() => result.current.redo())
    expect(result.current.hasUnsavedChanges).toBe(false)

    act(() => {
      changeName('Another draft')
      changeName('Saved')
    })
    expect(result.current.hasUnsavedChanges).toBe(false)
  })
})
