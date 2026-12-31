import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { ContainerStateBadge } from './runtime-containers-table-parts'

describe('platform copy in Polish', () => {
  it('translates known container states and shows unknown ones as Docker reports them', () => {
    renderWithLocale(
      <>
        <ContainerStateBadge state='running' />
        <ContainerStateBadge state='hibernating' />
      </>,
      'pl'
    )
    expect(screen.getByText('Działa')).toBeVisible()
    expect(screen.getByText('hibernating')).toBeVisible()
  })
})
