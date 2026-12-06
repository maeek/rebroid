import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect } from 'vitest'

export async function filterGridByText(value: string) {
  fireEvent.click(screen.getByRole('button', { name: /^Filter/ }))
  const sheet = screen.getByRole('dialog')
  fireEvent.change(within(sheet).getByRole('searchbox'), { target: { value } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
  await waitFor(() => expect(sheet).not.toBeInTheDocument())
}
