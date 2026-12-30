import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Hint } from './hint'

it('is read out only when asked, and always when it is a danger', () => {
  const { rerender } = render(<Hint>Applies at the next start.</Hint>)
  expect(screen.queryByRole('status')).toBeNull()

  rerender(<Hint live>Applies at the next start.</Hint>)
  expect(screen.getByRole('status')).toHaveTextContent('Applies at the next start.')

  rerender(<Hint tone='danger'>Enter a port.</Hint>)
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a port.')
})
