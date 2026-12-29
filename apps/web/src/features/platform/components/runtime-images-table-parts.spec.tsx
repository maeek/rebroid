import { render, screen } from '@testing-library/react'
import { useTranslations } from 'next-intl'
import { expect, it, vi } from 'vitest'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { createImageColumns } from './runtime-images-table-parts'
import type { OnDockerHost, PlatformInventoryImage } from '@/shared/contracts/platform'

vi.mock('@/server/orchestrator/platform/image-actions', () => ({ pullPlatformImageAction: vi.fn() }))

const image = (repoTag: string, overrides: Partial<PlatformInventoryImage> = {}) =>
  ({
    hostId: 'local',
    hostName: 'This host',
    id: `sha256:${repoTag}`,
    shortId: repoTag,
    repoTags: [repoTag],
    repoDigests: [],
    sizeBytes: 1,
    createdAt: '1970-01-01T00:00:00Z',
    labels: {},
    containers: 0,
    applications: [],
    update: null,
    updateReference: repoTag,
    updateCheckedAt: null,
    ...overrides
  }) as unknown as OnDockerHost<PlatformInventoryImage>

const Grid = ({ images }: { images: OnDockerHost<PlatformInventoryImage>[] }) => (
  <DataGrid
    columns={createImageColumns(useTranslations('platform'), useTranslations('platform.images'))}
    data={images}
    getRowId={({ id }) => id}
  />
)

it('says nothing about Android for an image that has nothing to do with it', () => {
  render(<Grid images={[image('nginx:latest')]} />)
  expect(screen.queryByText(/Generic|Spoofing|Redroid/)).toBeNull()
  expect(screen.getByLabelText('The image does not say when it was built')).toBeInTheDocument()
})

it('names what an Android image holds', () => {
  render(<Grid images={[image('redroid/redroid:14.0.0-latest')]} />)
  expect(screen.getByText('Redroid')).toBeInTheDocument()
  expect(screen.queryByText(/n\/a/)).toBeNull()
})

it('leads from an image to its containers', () => {
  render(<Grid images={[image('nginx:latest', { containers: 2 })]} />)
  expect(screen.getByRole('link', { name: 'Containers: 2' })).toHaveAttribute(
    'href',
    '/admin/docker/containers?image=sha256%3Anginx%3Alatest'
  )
})

it('has the ID below the name, and says when the ID is all there is', () => {
  render(
    <Grid
      images={[
        image('nginx:latest', { shortId: '0a1b2c3d4e5f' }),
        image('x', { id: 'sha256:f', shortId: 'f5e4d3c2b1a0', repoTags: [] })
      ]}
    />
  )
  expect(screen.getByRole('link', { name: 'nginx:latest' })).toBeInTheDocument()
  expect(screen.getByText('0a1b2c3d4e5f')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'f5e4d3c2b1a0' })).toBeInTheDocument()
  expect(screen.getByText('No name')).toBeInTheDocument()
})
