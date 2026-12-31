// @vitest-environment jsdom

import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { machineColors, type MachineColorSource } from './machine-color'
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
})
