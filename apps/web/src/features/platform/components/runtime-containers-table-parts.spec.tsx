import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { createContainerColumns } from './runtime-containers-table-parts'
import type { PlatformTranslator } from './platform-translator'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'

const container = {
  hostId: 'local',
  id: 'c1',
  shortId: 'c1',
  names: ['web'],
  labels: {},
  networks: [],
  ports: [{ ip: '0.0.0.0', privatePort: 80, publicPort: 8080, type: 'tcp' }]
} as unknown as OnDockerHost<PlatformContainer>

it('names the link of a port with the text it shows', () => {
  const ports = createContainerColumns(((key: string) => key) as unknown as PlatformTranslator).filter(
    ({ id }) => id === 'ports'
  )
  render(
    <DataGrid
      columns={ports}
      data={[container]}
      getRowId={({ id }) => id}
    />
  )
  const link = screen.getByRole('link', { name: 'Open port 8080:80 in a new tab' })
  expect(link).toHaveTextContent('8080:80')
  expect(link).toHaveAttribute('href', 'http://localhost:8080')
})
