import { machineUnavailable } from '@rebroid/core/automation/schedule-skips'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import en from '@/i18n/messages/en/automationTriggers.json'
import pl from '@/i18n/messages/pl/automationTriggers.json'
import { renderWithLocale } from '@/test/i18n'
import { WorkflowRunResult } from './workflow-run-result'

describe('WorkflowRunResult', () => {
  it('shows one empty result without a redundant badge or timestamp', () => {
    render(
      <WorkflowRunResult
        status='never_run'
        at={null}
        error={null}
        workflowId='example'
      />
    )
    expect(screen.getAllByText('Never run')).toHaveLength(1)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('links a failure directly to its run trace', () => {
    render(
      <WorkflowRunResult
        status='failed'
        at='2026-11-08T09:00:00Z'
        error='Device did not become ready before the startup deadline.'
        workflowId='example workflow'
        runId='failed-run'
      />
    )
    expect(screen.queryByText(/Device did not become ready/)).toBeNull()
    expect(screen.getByRole('link', { name: 'View failure' })).toHaveAttribute(
      'href',
      '/automations/workflows/example%20workflow/runs/failed-run'
    )
  })

  it('shows the result and its link in the active language', () => {
    renderWithLocale(
      <WorkflowRunResult
        status='failed'
        at='2026-11-08T09:00:00Z'
        error='Device did not become ready before the startup deadline.'
        workflowId='example'
        runId='failed-run'
      />,
      'pl'
    )
    expect(screen.getByText('Błąd')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Pokaż błąd' })).toBeVisible()
  })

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

  it('says why a schedule started no run, and shows an unknown reason as received', () => {
    const skipped = (error: string) => (
      <WorkflowRunResult
        status='failed'
        at={null}
        skippedAt='2026-11-08T09:00:00Z'
        error={error}
        workflowId='example'
        runId={null}
      />
    )
    const { rerender } = renderWithLocale(
      skipped('Skipped (feature_disabled): Virtual machines are turned off, so they cannot run workflows.'),
      'pl'
    )
    expect(screen.getByText('Maszyny wirtualne były wyłączone.')).toBeVisible()
    expect(screen.getByText('Pominięto')).toBeVisible()
    expect(screen.queryByText('Błąd')).toBeNull()
    rerender(skipped('Saved trigger inputs have changed. Start a new run.'))
    expect(screen.getByText('Saved trigger inputs have changed. Start a new run.')).toBeVisible()
    expect(screen.queryByRole('link')).toBeNull()
  })
})

it('says why a tick was skipped in every language', () => {
  for (const { skipReason } of [en, pl])
    for (const reason of Object.keys(machineUnavailable)) expect(skipReason).toContain(`${reason} {`)
})
