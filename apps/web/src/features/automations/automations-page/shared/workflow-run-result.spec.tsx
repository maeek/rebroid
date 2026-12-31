import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { WorkflowRunResult } from './workflow-run-result'

describe('WorkflowRunResult', () => {
  it.each([
    ['en', 'Canceled'],
    ['pl', 'Anulowano']
  ] as const)('shows a canceled run as canceled, without a failure to open, in %s', (locale, label) => {
    renderWithLocale(
      <WorkflowRunResult
        status='canceled'
        at='2026-11-08T09:00:00Z'
        error={null}
        workflowId='example'
        runId='canceled-run'
      />,
      locale
    )
    expect(screen.getByText(label)).toBeVisible()
    expect(screen.queryByRole('link')).toBeNull()
  })
})
