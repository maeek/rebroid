import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { OperationsTable } from './docker-metrics-tables'
import type { Snapshot } from './docker-metrics-format'

const snapshot = {
  operations: [
    {
      class: 'mutation',
      operation: 'container.start',
      success: 10,
      errors: 2,
      timeouts: 5,
      retries: 1,
      slow: 0,
      averageDurationMs: 1500,
      maxDurationMs: 12_000
    }
  ]
} as unknown as Snapshot

describe('OperationsTable', () => {
  it('summarises problems with Polish plural forms', () => {
    renderWithLocale(
      <OperationsTable
        data={snapshot}
        loading={false}
      />,
      'pl'
    )
    expect(screen.getByText('2 błędy · 5 przekroczeń czasu · 1 ponowienie')).toBeVisible()
    expect(screen.getByText('Zmiana')).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Wywołania' })).toBeVisible()
  })
})
