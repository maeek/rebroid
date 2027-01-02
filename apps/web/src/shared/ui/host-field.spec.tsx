import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { HostColorsProvider } from '@/shared/model/hosts/host-colors-context'
import { HostField } from './host-field'

const local = { id: 'local', name: 'This machine' }
const attic = { id: '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01', name: 'attic' }

it('names the chosen agent, and offers no agent that is away', async () => {
  render(
    <HostField
      hosts={[local, attic, { id: 'c', name: 'cellar', connected: false }]}
      hostId={attic.id}
      onHostChange={vi.fn()}
    />
  )
  const field = screen.getByRole('combobox', { name: 'Agent' })
  expect(field).toHaveTextContent('attic')
  expect(field).not.toHaveTextContent(attic.id)

  fireEvent.click(field)
  expect(await screen.findByRole('option', { name: /cellar/ })).toHaveAttribute('aria-disabled', 'true')
})

it('is there for one choice only where there are agents', () => {
  const field = (
    <HostField
      hosts={[local]}
      hostId='local'
      onHostChange={vi.fn()}
    />
  )
  const { rerender } = render(field)
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  rerender(<HostColorsProvider colors={{ local: 'blue', [attic.id]: 'teal' }}>{field}</HostColorsProvider>)
  expect(screen.getByRole('combobox', { name: 'Agent' })).toHaveTextContent('This machine')
})
