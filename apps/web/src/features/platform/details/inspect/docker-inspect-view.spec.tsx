import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DockerInspectView } from './docker-inspect-view'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const inspect = {
  Id: 'sha256:abc',
  Config: { Env: ['NODE_ENV=production'], Labels: { 'org.example.name': 'sidecar' } },
  NetworkSettings: { Ports: { '8000/tcp': null } }
}

const view = () =>
  render(
    <DockerInspectView
      resource='image'
      value={inspect}
    />
  )

describe('Docker inspect view', () => {
  it('filters by key or value and opens the groups that lead to a match', () => {
    view()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter keys and values' }), {
      target: { value: 'sidecar' }
    })
    expect(screen.getByText('1 match')).toBeVisible()
    expect(screen.getByText('org.example.name')).toBeVisible()
    expect(screen.queryByText('sha256:abc')).toBeNull()
    expect(screen.queryByRole('button', { name: /^NetworkSettings/ })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter keys and values' }), {
      target: { value: 'nothing here' }
    })
    expect(screen.getByText('No keys or values match')).toBeVisible()
  })
})
