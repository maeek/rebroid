// @vitest-environment jsdom

import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { emptyDraft, type FieldValue } from './definition-draft'
import { DeviceFieldsForm } from './device-fields'
import { ResourcePanel, resourceState } from './resource-panels'
import type { VirtualMachineDefinition } from '@/shared/contracts/virtual-machines'

/** Types key by key, each after what the field shows. A number field is empty while its text is no number yet. */
const type = (field: HTMLInputElement, text: string) => {
  let typed = ''
  fireEvent.change(field, { target: { value: '' } })
  for (const key of text) {
    typed = (field.value || typed) + key
    fireEvent.change(field, { target: { value: typed } })
  }
}

const definition = { resources: { vcpus: 2, memoryMiB: 2048 }, devices: [] } as unknown as VirtualMachineDefinition

const Memory = () => {
  const [draft, setDraft] = useState(emptyDraft)
  const state = resourceState(definition, draft, undefined, false)
  return (
    <>
      <ResourcePanel
        section='ram'
        definition={definition}
        draft={draft}
        state={state}
        disabled={false}
        capacity={undefined}
        cpuModes={undefined}
        devices={[]}
        update={setDraft}
        tuning={null}
      />
      <output>{String(state.values.memoryMiB)}</output>
      <button onClick={() => setDraft(emptyDraft())}>Discard</button>
    </>
  )
}

const DiskLimit = () => {
  const [value, setValue] = useState<FieldValue>(null)
  return (
    <>
      <DeviceFieldsForm
        administers
        kind='disk'
        fields={{ device: 'disk', sourceType: 'file', file: '/a', totalBytesSec: value }}
        added={false}
        disabled={false}
        errors={{}}
        onChange={(_key, next) => setValue(next)}
      />
      <output>{String(value)}</output>
    </>
  )
}

it.each([
  ['1.75', 1792],
  ['10.25', 10_496],
  ['2.3', 2355],
  ['1.05', 1075],
  ['12', 12_288]
])('keeps the memory size %s as it is typed', (text, memoryMiB) => {
  render(<Memory />)
  const field = screen.getByRole<HTMLInputElement>('spinbutton')
  type(field, text)
  fireEvent.blur(field)
  expect(field).toHaveValue(Number(text))
  expect(screen.getByRole('status')).toHaveTextContent(String(memoryMiB))
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
  expect(field).toHaveValue(2)
})

it.each(['1.05', '12.375'])('keeps the disk limit %s as it is typed', text => {
  render(<DiskLimit />, { wrapper: QueryClientWrapper })
  const field = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Total throughput' })
  type(field, text)
  expect(field).toHaveValue(Number(text))
  expect(screen.getByRole('status')).toHaveTextContent(String(Math.round(Number(text) * 1024 ** 2)))
})
