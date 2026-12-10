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
  it('opens top-level groups and keeps nested ones collapsed until asked', () => {
    view()
    expect(screen.getByRole('button', { name: /^Config/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: /^Env/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('production')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(screen.getByText('production')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(screen.getByRole('button', { name: /^Config/ })).toHaveAttribute('aria-expanded', 'false')
  })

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

  it('switches to the raw JSON exactly as Docker returned it', () => {
    view()
    fireEvent.click(screen.getByRole('radio', { name: 'JSON' }))
    expect(screen.getByRole('region', { name: 'Inspect JSON' }).textContent).toBe(JSON.stringify(inspect, null, 2))
  })
})
