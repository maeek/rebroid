import { useState } from 'react'
import { render, screen } from '@testing-library/react'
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
      name: 'includeSystem',
      label: 'listPackages.set',
      no: 'listPackages.thirdParty',
      yes: 'listPackages.all'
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
const defaults = { path: '', x: 100, includeSystem: false, match: 'exact', timeoutMs: 10_000, intervalMs: 1000 }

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
/** The section comes before the group of its preset buttons. */
const section = () => screen.getAllByRole('group')[0]

it('completes what a step lacks or holds in another type, and keeps the rest', () => {
  expect(action.normalizeInput?.({ x: '7', path: null, match: 'other', timeoutMs: 5 })).toEqual({
    ...defaults,
    match: 'other',
    timeoutMs: 5
  })
})

it('says in a closed section which durations were changed', () => {
  showEditor({ timeoutMs: 20_000, intervalMs: 2000 })
  expect(section()).not.toHaveAttribute('open')
  expect(screen.getByText('· Custom timeout, Check every 2 s')).toBeVisible()
})
