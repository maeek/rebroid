import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DataGridPagination } from './data-grid-pagination'

describe('DataGridPagination', () => {
  it('shows just the count when the results fit one page', () => {
    render(
      <DataGridPagination
        pageIndex={0}
        pageSize={20}
        totalItems={2}
        itemLabels={{ singular: 'workflow', plural: 'workflows' }}
        onPageIndexChange={vi.fn()}
      />
    )

    expect(screen.getByText('2 workflows')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument()
  })
})
