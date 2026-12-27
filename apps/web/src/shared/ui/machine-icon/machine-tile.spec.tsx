// @vitest-environment jsdom

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useFaviconOverride } from '@/shared/ui/document-identity'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { machineColors, type MachineColorSource } from './machine-color'
import { MachineDocumentIdentity } from './machine-document-identity'
import { MachineIconTile } from './machine-icon'

/* eslint-disable testing-library/no-node-access -- The tile is decorative, so it has no role to query. */
const tiles = [
  [
    'MachineIconTile',
    (source: MachineColorSource) => (
      <MachineIconTile
        icon={null}
        {...source}
      />
    )
  ],
  [
    'WorkspaceIconTile',
    (source: MachineColorSource) => (
      <WorkspaceIconTile
        imageId='firefox'
        {...source}
      />
    )
  ]
] as const

const tileOf = (tile: React.ReactElement) => {
  const { unmount } = render(tile)
  const element = document.querySelector<HTMLElement>('[data-slot="machine-icon"]')
  if (!element) throw new Error('no tile')
  const { backgroundColor, color } = element.style
  const { className } = element
  unmount()
  return { backgroundColor, color, className }
}

/** The colours as the page reads them back. */
const styled = (source: MachineColorSource) => {
  const colors = machineColors(source)
  const { style } = document.createElement('span')
  style.backgroundColor = colors?.background ?? ''
  style.color = colors?.ink ?? ''
  return { backgroundColor: style.backgroundColor, color: style.color }
}

describe.each(tiles)('%s', (_name, tile) => {
  it('takes the colour of its name, or the one chosen for it', () => {
    expect(tileOf(tile({ name: 'web' }))).toMatchObject(styled({ name: 'web' }))
    expect(tileOf(tile({ name: 'web', color: 'pink' }))).toMatchObject(styled({ color: 'pink' }))
  })

  it('is neutral without a name, and never in the accent', () => {
    const { backgroundColor, color, className } = tileOf(tile({}))
    expect([backgroundColor, color]).toEqual(['', ''])
    expect(className).toContain('text-foreground-muted')
    expect(className).not.toMatch(/primary|accent/)
  })
})

const TabIcon = () => <output>{decodeURIComponent(useFaviconOverride() ?? '')}</output>

describe('the browser tab of a machine', () => {
  it('shows the tile of the lists, in the colour of the name and not of the longer title', () => {
    render(
      <>
        <TabIcon />
        <MachineDocumentIdentity
          title='Console of web'
          name='web'
          icon='debian'
        />
      </>
    )
    const colors = machineColors({ name: 'web' })
    const icon = screen.getByRole('status').textContent
    expect(icon).toContain(`fill="${colors?.background}"`)
    expect(icon).toContain(`stroke="${colors?.ink}"`)
  })
})
