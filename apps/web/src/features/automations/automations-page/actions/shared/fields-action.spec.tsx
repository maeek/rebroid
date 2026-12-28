import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AutomationInputContext } from '../../steps/value-ref/automation-input-bindings'
import { createFieldsAction } from './fields-action'

const summary = vi.fn((values: Record<string, unknown>) => JSON.stringify(values))
const action = createFieldsAction({
  uses: 'test.step',
  iconKey: 'device',
  intro: 'fields.fromTopLeft',
  fields: [
    { kind: 'text', name: 'path', label: 'files.source', absolutePath: true },
    { kind: 'columns', fields: [{ kind: 'number', name: 'x', label: 'pixels.x', default: 100 }] },
    {
      kind: 'boolean',
      name: 'requireSuccess',
      label: 'launchPackage.ifFails',
      no: 'launchPackage.continue',
      yes: 'launchPackage.fail'
    },
    {
      kind: 'select',
      name: 'match',
      label: 'uiText.match',
      default: 'exact',
      options: { exact: 'uiText.exact', contains: 'uiText.contains' }
    },
    {
      kind: 'advanced',
      label: 'launchPackage.advanced',
      fields: [
        { kind: 'duration', name: 'timeoutMs', label: 'fields.timeout', default: 10_000, min: 100, max: 120_000 },
        {
          kind: 'duration',
          name: 'intervalMs',
          label: 'uiText.checkEvery',
          default: 1000,
          min: 250,
          max: 10_000,
          presets: [2],
          changed: 'uiText.intervalSummary'
        }
      ]
    }
  ],
  summary
})
const defaults = { path: '', x: 100, requireSuccess: false, match: 'exact', timeoutMs: 10_000, intervalMs: 1000 }

const showEditor = (start: Record<string, unknown>) => {
  let saved = start
  function Step() {
    const [input, setInput] = useState(start)
    const patchInput = (patch: Record<string, unknown>) => {
      saved = { ...input, ...patch }
      setInput(saved)
    }
    return (
      <AutomationInputContext.Provider value={{ input, stepOptions: [], patchInput }}>
        <action.Editor
          commands={[]}
          input={input}
          uiState={{}}
          patchInput={patchInput}
          replaceInput={vi.fn()}
          patchUiState={vi.fn()}
        />
      </AutomationInputContext.Provider>
    )
  }
  render(<Step />)
  return () => saved
}
const choose = async (field: string, option: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: field }))
  const item = await screen.findByRole('option', { name: option })
  fireEvent.pointerDown(item, { pointerType: 'mouse' })
  fireEvent.click(item)
}
/** The section comes before the group of its preset buttons. */
const section = () => screen.getAllByRole('group')[0]

it('starts with the default of every field, also those in columns and sections', () => {
  expect(action.defaultInput()).toEqual(defaults)
})

it('completes what a step lacks or holds in another type, and keeps the rest', () => {
  expect(action.normalizeInput?.({ x: '7', path: null, match: 'other', timeoutMs: 5 })).toEqual({
    ...defaults,
    match: 'other',
    timeoutMs: 5
  })
})

it('summarizes the completed values', () => {
  const t = vi.fn()
  action.summary({ x: 'bad', requireSuccess: true }, t as never)
  expect(summary).toHaveBeenCalledWith({ ...defaults, requireSuccess: true }, t)
})

it('shows the defaults and writes only the field that changes, in its own type', async () => {
  const saved = showEditor({})
  expect(screen.getByText(/top.left/i)).toBeVisible()
  expect(screen.getByRole('spinbutton', { name: 'X' })).toHaveValue(100)
  fireEvent.change(screen.getByRole('spinbutton', { name: 'X' }), { target: { value: '7' } })
  expect(saved()).toEqual({ x: 7 })
  await choose('If the package cannot launch', 'Fail the step')
  await choose('Label match', 'Contains text')
  expect(saved()).toEqual({ x: 7, requireSuccess: true, match: 'contains' })
})

it('marks a path that is not absolute, and no other', () => {
  showEditor({})
  const path = screen.getByRole('textbox')
  expect(path).toBeValid()
  fireEvent.change(path, { target: { value: 'Download' } })
  expect(path).toBeInvalid()
  fireEvent.change(path, { target: { value: '/sdcard/Download' } })
  expect(path).toBeValid()
})

it('says in a closed section which durations were changed', () => {
  showEditor({ timeoutMs: 20_000, intervalMs: 2000 })
  expect(section()).not.toHaveAttribute('open')
  expect(screen.getByText('· Custom timeout, Check every 2 s')).toBeVisible()
})

it('writes a usual duration in milliseconds', () => {
  const saved = showEditor({ intervalMs: 249 })
  fireEvent.click(screen.getByRole('button', { name: '2 s' }))
  expect(saved()).toEqual({ intervalMs: 2000 })
})

it.each([99, 120_001])('opens the section when its time limit of %d ms is out of range', timeoutMs => {
  showEditor({ timeoutMs })
  expect(section()).toHaveAttribute('open')
})
