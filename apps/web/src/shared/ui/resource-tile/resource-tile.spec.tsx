import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { pagePath } from '@/shared/navigation/path'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { ResourceDetail, ResourceNameCell, ResourceTile } from './resource-tile'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const tile = (container: HTMLElement) => {
  // eslint-disable-next-line testing-library/no-node-access -- The decorative tile is hidden from assistive technology.
  const found = container.querySelector<HTMLElement>('[data-slot="machine-icon"]')
  if (!found) throw new Error('No tile')
  return found
}

describe('ResourceTile', () => {
  it('is neutral and shows the icon of its type', () => {
    const { container } = render(<ResourceTile type='image' />)
    expect(tile(container)).toHaveAttribute('data-machine-icon', 'image')
    expect(tile(container)).toHaveClass('bg-surface-band', 'text-foreground', styles.rowIcon)
    expect(tile(container)).not.toHaveAttribute('style')
    expect(tile(container).innerHTML).toContain('tabler-icon-stack-2')
  })

  it('is large beside a page title', () => {
    const { container } = render(
      <ResourceTile
        type='volume'
        size='page'
      />
    )
    expect(tile(container)).toHaveClass('size-14')
    expect(tile(container)).not.toHaveClass(styles.rowIcon, 'rounded-control')
  })
})

describe('ResourceNameCell', () => {
  it('links the name of a resource that has a page', () => {
    render(
      <ResourceNameCell
        type='host'
        name='Lab 1'
        href={pagePath('/admin/hosts/[hostId]', { hostId: 'lab-1' })}
      />
    )
    expect(screen.getByRole('link', { name: 'Lab 1' })).toHaveAttribute('href', '/admin/hosts/lab-1')
  })

  it('shows a plain name without a page, and anything else as given', () => {
    render(
      <>
        <ResourceNameCell
          type='volume'
          name='disk.qcow2'
        />
        <ResourceNameCell type='backup'>
          <em>Creating</em>
        </ResourceNameCell>
      </>
    )
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('disk.qcow2')).toBeVisible()
    expect(screen.getByText('Creating')).toBeVisible()
  })

  it('tells a resource apart below its name, outside the link', () => {
    render(
      <ResourceNameCell
        type='host'
        name='Lab 1'
        href={pagePath('/admin/hosts/[hostId]', { hostId: 'lab-1' })}
        detail={<ResourceDetail code>10.0.0.4</ResourceDetail>}
      />
    )
    expect(screen.getByRole('link', { name: 'Lab 1' })).toBeVisible()
    expect(screen.getByText('10.0.0.4')).toHaveClass('text-foreground-muted', 'font-mono')
  })

  it('has the size and slot of its placeholder, so a row does not move when it loads', () => {
    const grid = (loading: boolean) => (
      <DataGrid
        loading={loading ? { rowCount: 1 } : false}
        columns={[
          {
            id: 'name',
            header: 'Name',
            meta: { mobile: 'title', label: 'Name', skeleton: { kind: 'text', tile: true } },
            cell: () => (
              <ResourceNameCell
                type='network'
                name='bridge'
              />
            )
          }
        ]}
        data={loading ? [] : [{ id: 'a' }]}
        getRowId={({ id }) => id}
      />
    )
    const loading = render(grid(true))
    // eslint-disable-next-line testing-library/no-node-access -- The placeholder is hidden from assistive technology.
    expect(tile(loading.container).firstElementChild).toHaveClass(styles.rowIcon)
    loading.unmount()
    expect(tile(render(grid(false)).container)).toHaveClass(styles.rowIcon)
  })
})
