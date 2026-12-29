import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
    expect(screen.queryByRole('switch', { name: 'Show secrets' })).toBeNull()
  })

  it('covers secrets in the fields, the filter and the JSON until they are asked for, and copies them all the same', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const document = { Env: ['DB_PASSWORD=hunter2', 'API_TOKEN=(hidden)', 'TZ=UTC'] }
    const { container } = render(
      <DockerInspectView
        resource='container'
        value={document}
      />
    )
    const filter = screen.getByRole('searchbox', { name: 'Filter keys and values' })
    expect(container.innerHTML).not.toContain('hunter2')
    expect(screen.getByText('Hidden by Rebroid')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Copy API_TOKEN' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Copy DB_PASSWORD' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('hunter2'))

    fireEvent.change(filter, { target: { value: 'hunter' } })
    expect(await screen.findByText('No keys or values match')).toBeVisible()
    fireEvent.change(filter, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show DB_PASSWORD' }))
    expect(screen.getByText('hunter2')).toBeVisible()

    fireEvent.click(screen.getByRole('radio', { name: 'JSON' }))
    const json = screen.getByRole('region', { name: 'Inspect JSON' })
    expect(json.textContent).toContain('DB_PASSWORD=••••••••')
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(JSON.stringify(document, null, 2)))
    fireEvent.click(screen.getByRole('switch', { name: 'Show secrets' }))
    expect(json.textContent).toBe(JSON.stringify(document, null, 2))
  })
})
