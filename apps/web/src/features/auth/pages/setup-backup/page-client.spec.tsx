import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { SetupBackupPageClient } from './page-client'

vi.mock('next-auth/react', () => ({ signOut: vi.fn() }))

it('offers the restore and a way on without it', () => {
  render(<SetupBackupPageClient restore={<button type='button'>Choose backup</button>} />)
  expect(screen.getByRole('navigation', { name: 'Setup steps' })).toHaveTextContent('Step 2 of 4: Backup')
  expect(screen.getByRole('button', { name: 'Choose backup' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Start without a backup' })).toHaveAttribute('href', '/setup/usage')
})
