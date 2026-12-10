import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { WorkflowLastRunProvider } from './workflow-last-run'
import type { WorkflowLastRun } from '../../editor/types'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(() => new Promise(() => {})) }))

const run = (status: WorkflowLastRun['status']): WorkflowLastRun => ({
  id: 'run-1',
  trigger: 'manual',
  status,
  targetDeviceId: 'device-1',
  automationTriggerId: null,
  createdAt: '2026-12-10T10:00:00.000Z',
  stepResults: []
})

function Draft() {
  const [text, setText] = useState('')
  return (
    <input
      aria-label='Draft'
      value={text}
      onChange={event => setText(event.target.value)}
    />
  )
}

it('keeps the step list mounted when a run starts or finishes', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = (initial: WorkflowLastRun | null) => (
    <QueryClientProvider client={client}>
      <WorkflowLastRunProvider
        workflowId='workflow-1'
        initial={initial}
      >
        <Draft />
      </WorkflowLastRunProvider>
    </QueryClientProvider>
  )
  const { rerender } = render(view(run('success')))
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'unsaved edit' } })

  rerender(view(run('running')))
  expect(screen.getByLabelText('Draft')).toHaveValue('unsaved edit')
  rerender(view(null))
  expect(screen.getByLabelText('Draft')).toHaveValue('unsaved edit')
})
