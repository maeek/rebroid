import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { RegistryViews } from './registry-views'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

it('switches between the library and review', () => {
  render(
    <RegistryViews
      value='library'
      views={['library', 'review', 'templates']}
    />
  )
  expect(screen.getByRole('radio', { name: 'APK library' })).toBeChecked()
  fireEvent.click(screen.getByRole('radio', { name: 'Review' }))
  expect(push).toHaveBeenCalledWith('/registry?view=review')
  fireEvent.click(screen.getByRole('radio', { name: 'VM templates' }))
  expect(push).toHaveBeenCalledWith('/registry?view=templates')
})
